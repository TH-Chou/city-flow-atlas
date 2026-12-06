import {months,dates,totalHours,cohorts} from './months'
import { boroughs, eligibleDay, eligiblePeriod, overview, type Flow, type MapFlow, type Query, type Result } from './model'

const cache = new Map<string,Promise<Uint32Array>>()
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
let latest=0
self.onmessage=async ({data:q}:MessageEvent<Query>)=>{
  latest=q.id
  try {
    let analysisError:string|undefined
    const parts=await Promise.all(months.map(async month=>{
      const file=month.directory+q.filters.clock,rows=await data(file)
      const offset=dates.findIndex(date=>date.month===month)*24
      let metrics:Uint32Array|undefined
      if(q.analysis){
        try {
          metrics=await data(file+'-metrics')
          if(metrics.length!==rows.length)throw new Error('Journey measures and trip counts have different lengths.')
        } catch(e){metrics=undefined;analysisError=String(e)}
      }
      return {rows,metrics,offset}
    }))
    if(q.id!==latest)return
    const f=q.filters, base=q.manifest.base
    const b=new Int8Array(base)
    for(const [id,z] of Object.entries(q.manifest.zones)) b[+id]=boroughs.indexOf(z.borough)
    const v=q.view??overview
    const mode=v.mode
    function collect(group:'a'|'b',withMetrics:boolean){
      const calendar=Uint8Array.from({length:totalHours},(_,h)=>{
        const day=Math.floor(h/24)
        let include=eligibleDay(day,f.day)
        if(mode==='week')include=eligibleDay(day,group==='a'?'weekend':'weekday')
        const date=dates[day]
        if(mode==='holiday')include=date.month===months[0] && date.weekday===4 && date.holiday===(group==='a')
        return Number(include && eligiblePeriod(f.period,h%24))
      })
      const matrix=Array<number>(25).fill(0), hourly=Array<number>(totalHours).fill(0),contextHourly=Array<number>(totalHours).fill(0)
      const profile=Array<number>(24).fill(0),zoneTotals=Array<number>(base).fill(0)
      const tourZones=Array<number>(base).fill(0),partnerZones=Array<number>(base).fill(0),pairs=new Uint32Array(base*base)
      const hours=Array.from({length:24},()=>({trips:0,cents:0,seconds:0}))
      const routeCents=withMetrics?new Float64Array(base*base):undefined
      const routeSeconds=withMetrics?new Float64Array(base*base):undefined
      const window=calendar.map((include,h)=>{
        const hour=h%24, inside=mode==='overview'?h>=f.from && h<f.to:hour>=v.start && hour<v.end
        return Number(include && inside && (v.frame===-1 || hour===v.frame))
      })
      let total=0,city=0,scope=0,withinZone=0
      for(const {rows,metrics,offset} of parts){
        for(let i=0;i<rows.length;i+=2){
          const key=rows[i],n=rows[i+1],d=key%base,k=(key-d)/base,o=k%base,h=offset+(k-o)/base
          if(!calendar[h] || f.noAirports && (o===132 || o===138))continue
          const inside=window[h],endpoint=f.clock==='pickup'?o:d
          if(inside){city+=n;tourZones[endpoint]+=n}
          if(f.zone && endpoint!==f.zone)continue
          const cell=b[o]*5+b[d]
          if(inside){matrix[cell]+=n;scope+=n}
          if(f.pair>=0 && f.pair!==cell)continue
          const hour=h%24
          contextHourly[h]+=n
          if(mode!=='overview' || h>=f.from && h<f.to)profile[hour]+=n
          if(v.frame===-1 || hour===v.frame)hourly[h]+=n
          if(!inside)continue
          const pair=o*base+d
          total+=n;pairs[pair]+=n;zoneTotals[endpoint]+=n
          partnerZones[f.clock==='pickup'?d:o]+=n
          if(o===d)withinZone+=n
          if(withMetrics && metrics){
            const slot=hours[hour]
            slot.trips+=n;slot.cents+=metrics[i];slot.seconds+=metrics[i+1]
            routeCents![pair]+=metrics[i];routeSeconds![pair]+=metrics[i+1]
          }
        }
      }
      const flows:Flow[]=[]
      for(let k=0;k<pairs.length;k++)if(pairs[k] && Math.floor(k/base)!==k%base)
        flows.push({o:Math.floor(k/base),d:k%base,n:pairs[k]})
      flows.sort((a,b)=>b.n-a.n || a.o-b.o || a.d-b.d)
      const result:Result={total,city,scope,hourly,contextHourly,profile,matrix,zoneTotals,tourZones,partnerZones,heatZones:f.zone?partnerZones:zoneTotals,flows:flows.slice(0,48),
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
      for(let k=0;k<pairs.length;k++){
        const o=Math.floor(k/base),d=k%base
        const a=pairs[k]/daysA,b=other.pairs[k]/daysB
        if(o!==d && a!==b)changes.push({o,d,n:a-b,a,b})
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
