import {months,dates,totalHours,cohorts} from './months'
import { boroughs, eligibleDay, eligiblePeriod, overview, type Flow, type MapFlow, type Query, type Result } from './model'

interface IndexedCounts {
  length:number
  span:Uint32Array
  hourTotal:Uint32Array
  o:Uint16Array
  d:Uint16Array
  n:Uint32Array
}

const cache = new Map<string,Promise<Uint32Array>>()
const indexedCache = new Map<string,Promise<IndexedCounts>>()
function data(file:string) {
  let pending=cache.get(file)
  if(!pending){
    pending=fetch(import.meta.env.BASE_URL+'data/'+file+'.bin.gz').then(async r=>{
      if(!r.ok || !r.body) throw new Error('Could not load the hourly data.')
      const payload=await r.arrayBuffer()
      const header=new Uint8Array(payload,0,2)
      // Static hosts may send Content-Encoding: gzip and decompress at the HTTP layer.
      if(header[0]!==0x1f || header[1]!==0x8b)return new Uint32Array(payload)
      const stream=new Blob([payload]).stream().pipeThrough(new DecompressionStream('gzip'))
      return new Uint32Array(await new Response(stream).arrayBuffer())
    }).catch(e=>{cache.delete(file);throw e})
    cache.set(file,pending)
  }
  return pending
}
function indexedData(file:string,base:number,hours:number) {
  const cacheKey=file+':'+base+':'+hours
  let pending=indexedCache.get(cacheKey)
  if(!pending){
    pending=data(file).then(rows=>{
      const count=rows.length>>>1,baseSq=base*base
      const span=new Uint32Array(hours+1),hourTotal=new Uint32Array(hours)
      const o=new Uint16Array(count),d=new Uint16Array(count),n=new Uint32Array(count)
      let cursor=0
      for(let j=0;j<count;j++){
        const key=rows[j*2],trips=rows[j*2+1]
        const lh=(key/baseSq)|0
        while(cursor<=lh)span[cursor++]=j
        const rem=key-lh*baseSq,dest=rem%base
        o[j]=(rem-dest)/base
        d[j]=dest
        n[j]=trips
        hourTotal[lh]+=trips
      }
      while(cursor<=hours)span[cursor++]=count
      // Release raw interleaved buffer once unpacked into hour-indexed columns.
      cache.delete(file)
      return {length:rows.length,span,hourTotal,o,d,n}
    }).catch(e=>{indexedCache.delete(cacheKey);throw e})
    indexedCache.set(cacheKey,pending)
  }
  return pending
}
let latest=0
self.onmessage=async ({data:q}:MessageEvent<Query>)=>{
  latest=q.id
  try {
    let analysisError:string|undefined
    const base=q.manifest.base
    const parts=await Promise.all(months.map(async month=>{
      const monthHours=month.days*24
      const file=month.directory+q.filters.clock,indexed=await indexedData(file,base,monthHours)
      const offset=dates.findIndex(date=>date.month===month)*24
      let metrics:Uint32Array|undefined
      if(q.analysis){
        try {
          metrics=await data(file+'-metrics')
          if(metrics.length!==indexed.length)throw new Error('Journey measures and trip counts have different lengths.')
        } catch(e){metrics=undefined;analysisError=String(e)}
      }
      return {indexed,metrics,offset,monthHours}
    }))
    if(q.id!==latest)return
    const f=q.filters
    const b=new Int8Array(base)
    for(const [id,z] of Object.entries(q.manifest.zones)) b[+id]=boroughs.indexOf(z.borough)
    const cellOf=new Uint8Array(base*base)
    for(let orig=0;orig<base;orig++){
      const bo=b[orig]*5,row=orig*base
      for(let dest=0;dest<base;dest++)cellOf[row+dest]=bo+b[dest]
    }
    const v=q.view??overview
    const mode=v.mode
    const isPickup=f.clock==='pickup',noAir=f.noAirports,wantZone=f.zone,wantPair=f.pair
    const fastOutside=!noAir && !wantZone && wantPair<0
    function collect(group:'a'|'b',withMetrics:boolean){
      const calendar=Uint8Array.from({length:totalHours},(_,h)=>{
        const day=Math.floor(h/24)
        let include=eligibleDay(day,f.day)
        if(mode==='week')include=eligibleDay(day,group==='a'?'weekend':'weekday')
        const date=dates[day]
        if(mode==='holiday')include=date.month===months[0] && date.weekday===4 && date.holiday===(group==='a')
        return Number(include && eligiblePeriod(f.period,h%24))
      })
      const matrix=new Float64Array(25), hourly=new Float64Array(totalHours),contextHourly=new Float64Array(totalHours)
      const profile=new Float64Array(24),zoneTotals=new Float64Array(base)
      const tourZones=new Float64Array(base),partnerZones=new Float64Array(base),pairs=new Uint32Array(base*base)
      const hours=Array.from({length:24},()=>({trips:0,cents:0,seconds:0}))
      const routeCents=withMetrics?new Float64Array(base*base):undefined
      const routeSeconds=withMetrics?new Float64Array(base*base):undefined
      const window=calendar.map((include,h)=>{
        const hour=h%24, inside=mode==='overview'?h>=f.from && h<f.to:hour>=v.start && hour<v.end
        return Number(include && inside && (v.frame===-1 || hour===v.frame))
      })
      let total=0,city=0,scope=0,withinZone=0
      for(const {indexed,metrics,offset,monthHours} of parts){
        const {span,hourTotal,o:oCol,d:dCol,n:nCol}=indexed
        const trackMetrics=withMetrics && !!metrics
        for(let lh=0;lh<monthHours;lh++){
          const h=offset+lh
          if(!calendar[h])continue
          const start=span[lh],end=span[lh+1]
          if(start===end)continue
          const hour=h%24,inside=window[h]
          const inProfile=mode!=='overview' || (h>=f.from && h<f.to)
          const inHourly=v.frame===-1 || hour===v.frame
          if(!inside){
            let matched=0
            if(fastOutside){
              matched=hourTotal[lh]
            }else{
              for(let j=start;j<end;j++){
                const orig=oCol[j]
                if(noAir && (orig===132 || orig===138))continue
                const dest=dCol[j],endpoint=isPickup?orig:dest
                if(wantZone && endpoint!==wantZone)continue
                if(wantPair>=0 && cellOf[orig*base+dest]!==wantPair)continue
                matched+=nCol[j]
              }
            }
            if(matched){
              contextHourly[h]+=matched
              if(inProfile)profile[hour]+=matched
              if(inHourly)hourly[h]+=matched
            }
            continue
          }
          const slot=hours[hour]
          let matched=0,hCents=0,hSeconds=0
          for(let j=start;j<end;j++){
            const orig=oCol[j]
            if(noAir && (orig===132 || orig===138))continue
            const dest=dCol[j],trips=nCol[j],endpoint=isPickup?orig:dest
            city+=trips;tourZones[endpoint]+=trips
            if(wantZone && endpoint!==wantZone)continue
            const pair=orig*base+dest,cell=cellOf[pair]
            matrix[cell]+=trips;scope+=trips
            if(wantPair>=0 && wantPair!==cell)continue
            matched+=trips;pairs[pair]+=trips;zoneTotals[endpoint]+=trips
            partnerZones[isPickup?dest:orig]+=trips
            if(orig===dest)withinZone+=trips
            if(trackMetrics){
              const mi=j*2,c=metrics![mi],s=metrics![mi+1]
              hCents+=c;hSeconds+=s
              routeCents![pair]+=c;routeSeconds![pair]+=s
            }
          }
          if(matched){
            total+=matched
            contextHourly[h]+=matched
            if(inProfile)profile[hour]+=matched
            if(inHourly)hourly[h]+=matched
            if(trackMetrics){
              slot.trips+=matched;slot.cents+=hCents;slot.seconds+=hSeconds
            }
          }
        }
      }
      const flows:Flow[]=[]
      for(let orig=0,k=0;orig<base;orig++){
        for(let dest=0;dest<base;dest++,k++){
          const count=pairs[k]
          if(count && orig!==dest)flows.push({o:orig,d:dest,n:count})
        }
      }
      flows.sort((a,b)=>b.n-a.n || a.o-b.o || a.d-b.d)
      const zoneArr=Array.from(zoneTotals),partnerArr=Array.from(partnerZones)
      const result:Result={total,city,scope,hourly:Array.from(hourly),contextHourly:Array.from(contextHourly),
        profile:Array.from(profile),matrix:Array.from(matrix),zoneTotals:zoneArr,tourZones:Array.from(tourZones),
        partnerZones:partnerArr,heatZones:f.zone?partnerArr:zoneArr,flows:flows.slice(0,48),
        mapFlows:sample(flows),withinZone,activeHours:window.reduce((a,b)=>a+b,0)}
      if(withMetrics)result.journeys={hours,routes:flows.slice(0,12).map(flow=>{
        const key=flow.o*base+flow.d
        return {...flow,trips:flow.n,cents:routeCents![key],seconds:routeSeconds![key]}
      })}
      return {result,pairs}
    }
    // Include high-volume routes and regional leaders so Midtown does not crowd out the other boroughs.
    function sample<T extends MapFlow>(sorted:T[]){
      const perCell=new Uint32Array(25),perOrigin=new Uint8Array(base)
      return sorted.filter((d,index)=>{
        const cell=b[d.o]*5+b[d.d]
        const first=perOrigin[d.o]===0
        perOrigin[d.o]=1
        return ++perCell[cell]<=4 || index<80 || first && Math.abs(d.n)>=1
      })
    }
    const {result,pairs}=collect('a',!!q.analysis && !analysisError)
    if(mode!=='overview'){
      const other=collect('b',false),baseline=other.result,{daysA,daysB}=cohorts[mode]
      const changes:MapFlow[]=[]
      for(let orig=0,k=0;orig<base;orig++){
        for(let dest=0;dest<base;dest++,k++){
          if(orig===dest)continue
          const ca=pairs[k],cb=other.pairs[k]
          if(!ca && !cb)continue
          const a=ca/daysA,bVal=cb/daysB
          if(a!==bVal)changes.push({o:orig,d:dest,n:a-bVal,a,b:bVal})
        }
      }
      changes.sort((a,b)=>Math.abs(b.n)-Math.abs(a.n) || a.o-b.o || a.d-b.d)
      result.tourZones=result.tourZones.map((n,i)=>n+baseline.tourZones[i])
      result.comparison={mode,...cohorts[mode],bTotal:baseline.total,bCity:baseline.city,bWithinZone:baseline.withinZone,bPartnerZones:baseline.partnerZones,bMatrix:baseline.matrix,bProfile:baseline.profile,
        deltaHeat:result.heatZones.map((n,i)=>n/daysA-baseline.heatZones[i]/daysB),
        deltaZones:result.zoneTotals.map((n,i)=>n/daysA-baseline.zoneTotals[i]/daysB),deltaFlows:sample(changes)}
    }
    if(analysisError)result.analysisError=analysisError
    self.postMessage({id:q.id,result})
  } catch(e){self.postMessage({id:q.id,error:String(e)})}
}
