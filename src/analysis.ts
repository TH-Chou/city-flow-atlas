import {motionAllowed} from './profile-motion'
import {months,dates as calendar,totalHours} from './months'
import { easeCubicOut, interpolateRgb, line, max, scaleLinear, select } from 'd3'
import { boroughs, format, short, windowLabel, type CityReference, type Filters, type JourneyStats, type Manifest, type Result, type Totals } from './model'
import './analysis.css'

type Metric='share'|'duration'|'fare'
type Sort='trips'|'duration'|'fare'
type Route=JourneyStats['routes'][number]
type Selection={f:Filters;r:Result;frame:number}
const byId=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const money=(n:number)=>n.toLocaleString('en-US',{style:'currency',currency:'USD'})
const metricValue=(d:Totals,metric:Metric,total:number)=>{
  if(metric==='share')return total?100*d.trips/total:null
  if(!d.trips)return null
  return metric==='fare'?d.cents/(100*d.trips):d.seconds/(60*d.trips)
}
const metricLabel=(n:number|null,metric:Metric)=>n===null?'—':metric==='fare'?money(n):n.toFixed(1)+(metric==='share'?'%':' min')
const mean=(d:Route,field:Sort)=>field==='trips'?d.trips:metricValue(d,field,0)!

export function createAnalysis(
  manifest:Manifest,
  reference:CityReference,
  request:()=>void,
  chooseWindow:(a:number,b:number)=>void,
  spotlightRoute?:(o:number,d:number)=>void,
  chooseZone?:(id:number)=>void
){
  const panel=byId('analysis'),content=byId('analysis-content')
  const measure=byId<HTMLSelectElement>('measure'), table=select('#routes-table tbody')
  const chart=select<SVGSVGElement,unknown>('#rhythm-chart').attr('role','group')
  const axes=chart.append('g'),bars=chart.append('g'),cityLine=chart.append('path')
    .attr('stroke','#345963').attr('stroke-width',1.8).attr('fill','none').attr('stroke-dasharray','4 3')
  const targets=chart.append('g'), dates:HTMLButtonElement[]=[]
  const calendarToggle=byId('calendar-toggle'),dailyBody=byId('daily-body')
  calendarToggle.onclick=()=>{
    dailyBody.hidden=!dailyBody.hidden
    calendarToggle.setAttribute('aria-expanded',String(!dailyBody.hidden))
    byId('calendar-actions').hidden=dailyBody.hidden
  }
  const calendarColor=interpolateRgb('#eef4f2','#14505c')
  let current:Selection|undefined,sort:Sort='trips',descending=true,activeHour=0
  let displayRows:Route[]=[]
  function waiting(){
    content.hidden=true;byId('analysis-status').textContent='Loading journey measures…'
  }
  function drawRhythm(){
    if(!current?.r.journeys || panel.hidden || content.hidden)return
    const {r,f}=current,metric=measure.value as Metric
    const city=reference[f.clock],selection=r.journeys!.hours
    const cityTotal=city.reduce((sum,slot)=>sum+slot.trips,0)
    const values=selection.map(d=>metricValue(d,metric,r.total)),baseline=city.map(d=>metricValue(d,metric,cityTotal)!)
    const width=chart.node()!.clientWidth
    if(width<50)return
    const x=scaleLinear().domain([-.5,23.5]).range([42,width-4])
    const y=scaleLinear().domain([0,Math.max(max(values,v=>v??0)??0,...baseline,1)]).nice(3).range([127,10])
    chart.attr('viewBox','0 0 '+width+' 158').attr('aria-label','Hourly '+measure.selectedOptions[0].text+'. Use arrow keys to inspect hours.')
    axes.selectAll('*').remove()
    for(const tick of y.ticks(3)){
      axes.append('line').attr('x1',40).attr('x2',width-2).attr('y1',y(tick)).attr('y2',y(tick)).attr('stroke','#d7e0dc')
      axes.append('text').attr('class','tick-text').attr('x',35).attr('y',y(tick)+4).attr('text-anchor','end')
        .text(metric==='fare'?'$'+tick:tick+(metric==='share'?'%':''))
    }
    for(const h of [0,6,12,18,23])axes.append('text').attr('class','tick-text').attr('text-anchor','middle')
      .attr('x',x(h)).attr('y',148).text(String(h).padStart(2,'0'))
    const step=x(1)-x(0),barWidth=step*.65
    const rect=bars.selectAll<SVGRectElement,number|null>('rect').data(values).join(
      enter=>enter.append('rect').attr('y',127).attr('height',0))
      .interrupt().attr('x',(_,i)=>x(i)-barWidth/2).attr('width',barWidth).attr('fill','#cc5837')
    const finalY=(d:number|null)=>y(d??0)
    if(!motionAllowed())rect.attr('y',finalY).attr('height',d=>127-finalY(d))
    else rect.transition().duration(230).ease(easeCubicOut).attr('y',finalY).attr('height',d=>127-finalY(d))
    cityLine.attr('d',line<number>().x((_,i)=>x(i)).y(v=>y(v))(baseline))
    const caption=(h:number)=>String(h).padStart(2,'0')+':00 · selection '+metricLabel(values[h],metric)+' · city '+metricLabel(baseline[h],metric)+' · '+format(selection[h].trips)+' selected trips'
    const read=byId('rhythm-read')
    const standard=()=>{
      const peak=values.reduce<number>((best,n,i)=>n!==null && (best<0 || n>values[best]!)?i:best,-1)
      read.textContent=r.total && peak>=0?'Highest at '+String(peak).padStart(2,'0')+':00 · '+metricLabel(values[peak],metric):'No trips in this selection.'
    }
    standard()
    const hit=targets.selectAll<SVGRectElement,number>('rect').data(baseline).join('rect')
      .attr('fill','transparent').attr('x',(_,i)=>x(i)-step/2).attr('width',step).attr('height',127)
      .attr('tabindex',(_,i)=>i===activeHour?0:-1).attr('role','img').attr('aria-label',(_,i)=>caption(i))
    hit.each(function(_,i){
      const node=select(this)
      const inspect=()=>{read.textContent=caption(i);node.attr('fill','#203c4510')}
      const leave=()=>{node.attr('fill','transparent');standard()}
      node.on('pointerenter focus',inspect).on('pointerleave blur',leave)
        .on('keydown',(event:KeyboardEvent)=>{
          if(event.key!=='ArrowLeft' && event.key!=='ArrowRight')return
          event.preventDefault();activeHour=(i+(event.key==='ArrowRight'?1:23))%24
          hit.attr('tabindex',(_,j)=>j===activeHour?0:-1);hit.nodes()[activeHour].focus()
        })
    })
  }
  function drawCalendar({f,r}:Selection){
    const counts=Array.from({length:calendar.length},(_,day)=>{
      const start=Math.max(day*24,f.from),end=Math.min(day*24+24,f.to)
      return start<end?r.hourly.slice(start,end).reduce((a,b)=>a+b,0):0
    })
    const high=Math.max(...counts), read=byId('calendar-read')
    const fallback=()=>{read.textContent=high?'Busiest · '+calendar[counts.indexOf(high)].label+' · '+format(high)+' trips':'No trips in this window.'}
    fallback()
    const peak=byId<HTMLButtonElement>('peak-day')
    peak.disabled=!high
    peak.onclick=()=>{const day=counts.indexOf(high);chooseWindow(day*24,day*24+24)}
    byId('calendar-scale').textContent='0 – '+short(high)+' trips'
    dates.forEach((button,i)=>{
      const outside=i*24>=f.to || (i+1)*24<=f.from
      const intensity=high?counts[i]/high:0
      button.dataset.outside=String(outside)
      button.classList.toggle('peak-date',!!high && counts.indexOf(high)===i)
      button.style.backgroundColor=outside?'':calendarColor(intensity)
      button.style.color=outside?'':intensity>.64?'white':'#0e252a'
      button.setAttribute('aria-pressed',String(f.from===i*24 && f.to===i*24+24))
      const label=calendar[i].label+(outside?' · outside window':' · '+format(counts[i])+' selected trips')
      button.title=label;button.setAttribute('aria-label',label+'. Select this day.')
      button.onmouseenter=button.onfocus=()=>{read.textContent=label}
      button.onmouseleave=button.onblur=fallback
    })
  }
  for(const month of months){
    const block=document.createElement('div');block.className='month-calendar'
    const title=document.createElement('h4');title.textContent=month.label
    const week=document.createElement('div');week.className='calendar-week';week.setAttribute('aria-hidden','true')
    for(const letter of 'MTWTFSS'){
      const cell=document.createElement('span');cell.textContent=letter;week.append(cell)
    }
    const grid=document.createElement('div');grid.className='calendar-dates'
    calendar.forEach((date,i)=>{
      if(date.month!==month)return
      const b=document.createElement('button');b.type='button';b.textContent=String(date.day)
      b.dataset.day=String(i)
      if(date.day===1)b.style.gridColumnStart=String((date.weekday+6)%7+1)
      b.onclick=()=>chooseWindow(i*24,i*24+24);dates.push(b);grid.append(b)
    })
    block.append(title,week,grid);byId('calendar-grid').append(block)
  }
  byId('month-window').onclick=()=>chooseWindow(0,totalHours)
  function drawLedger(){
    if(!current?.r.journeys)return
    const {routes}=current.r.journeys
    const ordered=[...routes].sort((a,b)=>(mean(a,sort)-mean(b,sort))*(descending?-1:1) || a.o-b.o || a.d-b.d)
    displayRows=ordered
    byId<HTMLButtonElement>('ledger-export').disabled=!ordered.length
    const largest=max(routes,d=>d.n)??1
    const old=new Map<string,number>()
    const key=(d:Route)=>d.o+'-'+d.d
    table.selectAll<HTMLTableRowElement,Route>('tr').each(function(d){
      old.set(key(d),this.getBoundingClientRect().top)
      this.getAnimations().forEach(a=>a.cancel())
    })
    const rows=table.selectAll<HTMLTableRowElement,Route>('tr').data(ordered,key).join(enter=>{
      const tr=enter.append('tr').attr('tabindex',0)
      tr.append('td').attr('class','route-title')
      const count=tr.append('td').append('span').attr('class','ledger-volume')
      count.append('i').attr('aria-hidden','true').append('b');count.append('span')
      tr.append('td').attr('class','duration');tr.append('td').attr('class','fare')
      return tr
    }).order()
    rows.select('.route-title').text(d=>manifest.zones[d.o].name+' → '+manifest.zones[d.d].name)
    rows.select('.ledger-volume span').text(d=>format(d.n))
    rows.select('.ledger-volume b').style('transform',d=>'scaleX('+d.n/largest+')')
    rows.select('.duration').text(d=>mean(d,'duration').toFixed(1))
    rows.select('.fare').text(d=>money(mean(d,'fare')))
    rows.on('pointerenter focus',(_,d)=>spotlightRoute?.(d.o,d.d))
      .on('pointerleave blur',()=>spotlightRoute?.(0,0))
      .on('click',(_,d)=>{
        if(!chooseZone)return
        spotlightRoute?.(0,0)
        chooseZone(current?.f.zone===d.o?d.d:d.o)
      })
      .on('keydown',(event:KeyboardEvent,d)=>{
        if(event.key!=='Enter' && event.key!==' ')return
        event.preventDefault()
        if(!chooseZone)return
        spotlightRoute?.(0,0)
        chooseZone(current?.f.zone===d.o?d.d:d.o)
      })
    if(motionAllowed())rows.each(function(d){
      const start=old.get(key(d))
      if(start===undefined)return
      const dy=start-this.getBoundingClientRect().top
      if(Math.abs(dy)>1)this.animate([{transform:'translateY('+dy+'px)'},{transform:'translateY(0)'}],{duration:290,easing:'cubic-bezier(.16,1,.3,1)'})
    })
    const volume=routes.reduce((sum,d)=>sum+d.n,0)
    byId('ledger-scope').textContent='Top '+routes.length+' interzone routes by trips · '+format(volume)+' of '+format(current.r.total)+' selected trips'
    byId('ledger-empty').hidden=routes.length>0
    document.querySelectorAll<HTMLButtonElement>('[data-sort]').forEach(b=>{
      if(b.dataset.sort===sort)b.parentElement!.setAttribute('aria-sort',descending?'descending':'ascending')
      else b.parentElement!.removeAttribute('aria-sort')
    })
  }
  measure.onchange=drawRhythm
  byId('ledger-export').onclick=()=>{
    if(!current || !displayRows.length)return
    const {r,f}=current
    const records:(string|number)[][]=[['origin_id','origin','destination_id','destination','trips','metered_fare_cents_total','duration_seconds_total','mean_fare_usd','mean_duration_min','selection_trips','clock','window_start_hour','window_end_hour_exclusive','day_type','period','exclude_airport_origins','endpoint_zone','borough_pair_index','local_hour_frame' ,'first_date','last_date']]
    for(const d of displayRows)records.push([d.o,manifest.zones[d.o].name,d.d,manifest.zones[d.d].name,d.n,d.cents,d.seconds,
      mean(d,'fare').toFixed(2),mean(d,'duration').toFixed(2),r.total,f.clock,f.from,f.to,f.day,f.period,String(f.noAirports),f.zone,f.pair,current.frame<0?'all':current.frame,calendar[Math.floor(f.from/24)].iso,calendar[Math.ceil(f.to/24)-1].iso])
    const csv=records.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}))
    const link=document.createElement('a');link.href=url;link.download='nyc-'+calendar[Math.floor(f.from/24)].iso+'-'+f.clock+'-'+f.from+'-'+f.to+'-routes.csv'
    link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  document.querySelectorAll<HTMLButtonElement>('[data-sort]').forEach(b=>b.onclick=()=>{
    const field=b.dataset.sort as Sort
    descending=field===sort?!descending:true;sort=field;drawLedger()
  })
  new ResizeObserver(drawRhythm).observe(chart.node()!)
  return {enabled:()=>!panel.hidden,update(r:Result,f:Filters,frame=-1){
    current={r,f:{...f},frame}
    byId('analysis-preview').textContent=r.total?format(r.total)+' trips · hourly patterns and route rankings':'Hourly patterns and route rankings'
    const context=[windowLabel(f),f.clock==='pickup'?'Departures':'Arrivals']
    if(frame>=0)context.push(String(frame).padStart(2,'0')+':00')
    if(f.day!=='all')context.push(f.day==='weekday'?'Weekdays':'Weekends')
    if(f.period!=='all')context.push({day:'07–19h',night:'19–07h',late:'22–24h',evening:'18–21h'}[f.period])
    if(f.zone)context.push(manifest.zones[f.zone].name)
    if(f.pair>=0)context.push(boroughs[Math.floor(f.pair/5)]+' → '+boroughs[f.pair%5])
    if(f.noAirports)context.push('Airport origins excluded')
    byId('analysis-context').textContent=[...context,format(r.total)+' selected trips'].join(' · ')
    drawCalendar(current)
    if(panel.hidden)return
    if(!r.journeys){
      waiting()
      if(r.analysisError){
        const status=byId('analysis-status');status.textContent='Could not load journey measures. '
        const retry=document.createElement('button');retry.textContent='Retry';retry.onclick=()=>{waiting();request()};status.append(retry)
      }
      return
    }
    if(r.total){
      const fare=r.journeys.hours.reduce((sum,d)=>sum+d.cents,0)/(100*r.total)
      const minutes=r.journeys.hours.reduce((sum,d)=>sum+d.seconds,0)/(60*r.total)
      byId('analysis-preview').innerHTML='<span><strong>'+minutes.toFixed(1)+'</strong> min per trip</span>'+
        '<span><strong>'+money(fare)+'</strong> mean fare</span>'
    }
    byId('analysis-status').textContent='';content.hidden=false;drawRhythm();drawLedger()
  }}
}
