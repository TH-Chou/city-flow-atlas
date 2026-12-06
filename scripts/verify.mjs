// Run the built worker against the distributed data with both HTTP encoding behaviors.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { gunzipSync } from 'node:zlib'

const root=new URL('../dist/',import.meta.url)
if (!isMainThread) {
  globalThis.self=globalThis
  globalThis.fetch=async path=>{
    const bytes=await readFile(new URL(path.replace(/^\//,''),root))
    return new Response(workerData.decoded?gunzipSync(bytes):bytes)
  }
  globalThis.postMessage=value=>parentPort.postMessage(value)
  await import(new URL('assets/'+workerData.bundle,root))
  parentPort.on('message',data=>self.onmessage({data}))
} else {
  const manifest=JSON.parse(await readFile(new URL('data/manifest.json',root)))
  const cityReference=JSON.parse(await readFile(new URL('data/hourly-reference.json',root)))
  const septemberReference=JSON.parse(await readFile(new URL('data/2026-09/hourly-reference.json',root)))
  const bundle=(await readdir(new URL('assets/',root))).find(n=>n.startsWith('aggregate.worker-') && n.endsWith('.js'))
  assert.ok(bundle,'Build the atlas before running verification.')
  const defaults={clock:'pickup',day:'all',period:'all',noAirports:false,zone:0,pair:-1,from:0,to:744}
  const cases=[
    ['July pickups',{},2934025,2934025],
    ['July arrivals',{clock:'dropoff'},2933246,2933246],
    ['Queens to Manhattan, weekday day',{day:'weekday',period:'day',pair:10},76504,1441143],
    ['Queens to Manhattan, weekday night',{day:'weekday',period:'night',pair:10},45636,738330],
    ['Queens to Manhattan, weekend day',{day:'weekend',period:'day',pair:10},25583,404923],
    ['Queens to Manhattan, weekend night',{day:'weekend',period:'night',pair:10},18153,291103],
    ['Exclude JFK and LGA origins',{day:'weekday',period:'night',pair:10,noAirports:true},4097,661098],
    ['July 4, 22 to midnight',{zone:246,from:94,to:96},109,8954],
    ['July 11, 22 to midnight',{zone:246,from:262,to:264},325,11795],
    ['July 18, 22 to midnight',{zone:246,from:430,to:432},241,12439],
    ['July 25, 22 to midnight',{zone:246,from:598,to:600},208,11781],
    ['July 11, evening arrivals',{zone:246,clock:'dropoff',from:258,to:261},536,23116],
    ['Empty selection on a holiday weekday',{day:'weekday',from:72,to:96},0,0],
    ['September pickups',{from:744,to:1464},3637709,3637709],
    ['September arrivals',{clock:'dropoff',from:744,to:1464},3636300,3636300],
    ['All departures',{to:1464},6571734,6571734],
    ['All arrivals',{clock:'dropoff',to:1464},6569546,6569546],
    ['Adjacent observed hours across the gap',{from:743,to:745},5696,5696],
    ['September 30',{from:1440,to:1464},125143,125143],
    ['Labor Day excluded from weekdays',{day:'weekday',from:888,to:912},0,0]
  ]
  for(const decoded of [false,true])for(const analysis of [false,true]){
    const worker=new Worker(new URL(import.meta.url),{workerData:{bundle,decoded}})
    const elapsed=[]
    try {
      for(const [i,[name,patch,n,city]] of cases.entries()){
        const filters={...defaults,...patch}
        const begin=performance.now()
        const answer=await new Promise((resolve,reject)=>{
          function complete(value){worker.off('error',reject);resolve(value)}
          worker.once('message',complete).once('error',reject)
          worker.postMessage({id:i,filters,manifest,analysis})
        })
        assert.equal(answer.error,undefined,name)
        const r=answer.result
        assert.equal(r.hourly.length,1464,name)
        assert.equal(r.total,n,name)
        assert.equal(r.partnerZones.reduce((a,b)=>a+b,0),n,name)
        if(filters.zone)assert.equal(r.partnerZones[filters.zone],r.withinZone,name)
        if(filters.pair>=0 && filters.pair%6!==0)assert.equal(r.withinZone,0,name)
        assert.equal(r.city,city,name)
        assert.equal(r.matrix.reduce((a,b)=>a+b,0),r.scope,name)
        assert.equal(r.hourly.slice(filters.from,filters.to).reduce((a,b)=>a+b,0),n,name)
        if(analysis){
          assert.equal(r.analysisError,undefined,name)
          const {hours,routes}=r.journeys
          assert.equal(hours.length,24,name)
          for(const [hour,slot] of hours.entries()){
            let expected=0
            for(let h=filters.from;h<filters.to;h++)if(h%24===hour)expected+=r.hourly[h]
            assert.equal(slot.trips,expected,name)
          }
          assert.deepEqual(routes.map(({o,d,n})=>({o,d,n})),r.flows.slice(0,12),name)
          if(i<2)assert.deepEqual(hours,cityReference[filters.clock],name)
          if(name==='September pickups' || name==='September arrivals')assert.deepEqual(hours,septemberReference[filters.clock],name)
          if(name==='All departures' || name==='All arrivals'){
            const expected=cityReference[filters.clock].map((a,h)=>{
              const b=septemberReference[filters.clock][h]
              return {trips:a.trips+b.trips,seconds:a.seconds+b.seconds,cents:a.cents+b.cents}
            })
            assert.deepEqual(hours,expected,name)
          }
          if(name==='July 4, 22 to midnight'){
            assert.equal(hours.reduce((a,h)=>a+h.cents,0),276222)
            assert.equal(hours.reduce((a,h)=>a+h.seconds,0),139066)
            assert.deepEqual(routes[0],{o:246,d:48,n:12,trips:12,cents:26007,seconds:7357})
          }
        }else assert.equal(r.journeys,undefined,name)
        if(i>1)elapsed.push(performance.now()-begin)
      }
      if(!analysis){
        const compare=async(mode,patch,start=0,end=24,frame=-1)=>{
          const filters={...defaults,...patch},view={mode,start,end,frame}
          const reply=await new Promise((resolve,reject)=>{
            worker.once('message',resolve)
            worker.once('error',reject)
            worker.postMessage({id:100,manifest,filters,view})
          })
          assert.equal(reply.error,undefined)
          return reply.result
        }
        const sum=values=>values.reduce((a,b)=>a+b,0)
        const checkDelta=(r,daysA,daysB)=>{
          assert.equal(sum(r.zoneTotals),r.total)
          assert.equal(sum(r.heatZones),r.total)
          assert.equal(sum(r.partnerZones),r.total)
          assert.equal(sum(r.comparison.bPartnerZones),r.comparison.bTotal)
          assert.ok(Math.abs(sum(r.comparison.deltaHeat)-(r.total/daysA-r.comparison.bTotal/daysB))<1e-6)
          assert.ok(Math.abs(sum(r.comparison.deltaZones)-(r.total/daysA-r.comparison.bTotal/daysB))<1e-6)
          for(const route of r.comparison.deltaFlows)assert.equal(route.n,route.a-route.b)
        }
        const week=await compare('week',{pair:10,period:'night'})
        assert.deepEqual([week.total,week.city,week.comparison.bTotal,week.comparison.bCity],[37851,757515,94286,1738778])
        assert.equal(week.matrix[10],week.total);assert.equal(week.comparison.bMatrix[10],94286)
        assert.deepEqual([week.comparison.daysA,week.comparison.daysB],[16,43])
        checkDelta(week,16,43)
        const event=await compare('holiday',{zone:246},22,24)
        assert.deepEqual([event.total,event.comparison.bTotal,event.city,event.comparison.bCity],[109,774,8954,36015])
        assert(event.tourZones.filter(Boolean).length>20);assert(event.heatZones.filter(Boolean).length>10);
        assert.equal(event.zoneTotals[246],109);assert.equal(event.comparison.deltaZones[246],-149)
        assert.equal(sum(event.profile.slice(22)),109)
        assert.equal(sum(event.comparison.bProfile.slice(22)),774)
        assert.equal(event.partnerZones[48],12)
        assert.equal(event.comparison.bPartnerZones[246],event.comparison.bWithinZone)
        checkDelta(event,1,3)
        const frames=[]
        for(const h of [22,23])frames.push(await compare('holiday',{zone:246},22,24,h))
        assert.equal(sum(frames.map(r=>r.total)),109)
        assert.equal(sum(frames.map(r=>r.comparison.bTotal)),774)
        const arrivals=await compare('holiday',{zone:246,clock:'dropoff'},18,21)
        assert.deepEqual([arrivals.total,arrivals.comparison.bTotal],[173,1580])
        const full=await compare('overview',{})
        assert(full.mapFlows.length>100);assert.equal(sum(full.profile),full.total)
        console.log('Cohort differences, endpoints, hourly playback and zone routes passed')
      }
      elapsed.sort((a,b)=>a-b)
      console.log(cases.length+' checks passed · '+(decoded?'HTTP-decoded':'gzip file')+' · '+(analysis?'journey analysis':'overview')+' · median warm round trip '+elapsed[Math.floor(elapsed.length/2)].toFixed(1)+' ms')
    } finally {await worker.terminate()}
  }
}
