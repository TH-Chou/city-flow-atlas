import {julyHours,dates} from './months'
import {area, brushX, brushSelection, easeCubicInOut, line, max, pointer, scaleLinear, select, type D3BrushEvent} from 'd3'
import {createProfileMotion,motionAllowed,profileDuration} from './profile-motion'
import { format, short, windowLabel, type Filters, type Result } from './model'

export function createTimeline(change:(a:number,b:number,live?:boolean)=>void) {
  const svg=select<SVGSVGElement,unknown>('#time').attr('preserveAspectRatio','none')
  const animateProfile=createProfileMotion(svg.node()!)
  const grid=svg.append('g'), silhouette=svg.append('path').attr('fill','#b9cccc')
  const outline=svg.append('path').attr('fill','none').attr('stroke','#3a6269').attr('stroke-width',1)
  const dayBand=svg.append('rect').attr('y',9).attr('height',91)
    .attr('pointer-events','none').attr('fill','#db602e').attr('fill-opacity',.26).attr('display','none')
  const overlay=svg.append('g').attr('class','brush')
  const rule=svg.append('line').attr('pointer-events','none').attr('stroke','#a54024').attr('y1',9).attr('y2',100).attr('opacity',0)
  const x=scaleLinear()
  let hours=0, dragging=false
  let current:{r:Result; f:Filters}|undefined
  const read=document.getElementById('hour-read')!
  const calendar=document.getElementById('calendar-grid')!
  function previewDate(event:Event){
    const button=(event.target as Element).closest<HTMLButtonElement>('button[data-day]')
    if(!button || !current)return
    const start=Number(button.dataset.day)*24
    dayBand.attr('x',x(start)).attr('width',x(start+24)-x(start)).attr('display',null)
  }
  function clearDate(){dayBand.attr('display','none')}
  calendar.addEventListener('pointerover',previewDate)
  calendar.addEventListener('focusin',previewDate)
  calendar.addEventListener('pointerout',clearDate)
  calendar.addEventListener('focusout',clearDate)
  let highlighted:Element|null=null
  function highlightDay(index:number){
    if(highlighted?.getAttribute('data-day')===String(index))return
    highlighted?.classList.remove('day-active')
    highlighted=calendar.querySelector('[data-day="'+index+'"]')
    highlighted?.classList.add('day-active')
  }
  svg.on('pointermove',e=>{
    if(!current || e.buttons)return
    const [px,py]=pointer(e,svg.node()),[min,max]=x.range()
    if(px<min || px>max || py<9 || py>100){clearRead();return}
    const hour=Math.min(hours-1,Math.floor(x.invert(px))), d=Math.floor(hour/24)+1
    rule.attr('x1',x(hour+.5)).attr('x2',x(hour+.5)).attr('opacity',.8)
    highlightDay(d-1)
    read.classList.add('inspecting')
    read.textContent=dates[d-1].label+', '+String(hour%24).padStart(2,'0')+':00 · '+format(current.r.hourly[hour])+' trips'
  }).on('pointerleave',clearRead)
  function clearRead(){
    highlighted?.classList.remove('day-active')
    highlighted=null
    read.classList.remove('inspecting')
    rule.attr('opacity',0)
    read.textContent='New York local time'
  }
  function snapRange(sel:[number,number]|null):[number,number]{
    if(!sel)return [0,hours]
    const a=Math.max(0,Math.min(hours-1,Math.round(x.invert(sel[0]))))
    return [a,Math.min(hours,Math.max(a+1,Math.round(x.invert(sel[1]))))]
  }
  function brushed(e:D3BrushEvent<unknown>) {
    if(!e.sourceEvent || !current)return
    dragging=false
    const [a,b]=snapRange(e.selection as [number,number]|null)
    overlay.classed('full-domain',a===0 && b===hours)
    change(a,b,false)
    if(a===current.f.from && b===current.f.to)document.getElementById('window')!.textContent=
      windowLabel(current.f)+' · '+format(current.r.activeHours)+' hours · '+format(current.r.total)+' trips'
    overlay.call(brush.move,[x(a),x(b)])
  }
  const brush=brushX<unknown>().handleSize(5).on('brush',e=>{
    if(!current || !e.sourceEvent || !e.selection)return
    dragging=true
    clearRead()
    const [a,b]=snapRange(e.selection as [number,number])
    overlay.classed('full-domain',a===0 && b===hours)
    document.getElementById('window')!.textContent=windowLabel({...current.f,from:a,to:b})
    change(a,b,true)
  }).on('end',brushed)
  let drawnWidth=0
  function draw(animate=false){
    if(!current)return
    clearRead()
    clearDate()
    const w=svg.node()!.clientWidth,h=128,top=9,bottom=100
    if(!w){drawnWidth=0;return}
    drawnWidth=w
    const {r,f}=current
    svg.attr('viewBox','0 0 '+w+' '+h)
    hours=r.hourly.length
    x.domain([0,hours]).range([42,w-8])
    const ceiling=scaleLinear().domain([0,max(r.hourly)||1]).nice(3).domain()[1]
    grid.selectAll('*').remove()
    const labels=[0,.5,1].map(fraction=>{
      const y=bottom-(bottom-top)*fraction
      grid.append('line').attr('x1',42).attr('x2',w-8).attr('y1',y).attr('y2',y).attr('stroke','#dae1de')
      return grid.append('text').attr('class','tick-text').attr('x',35).attr('y',y+4).attr('text-anchor','end')
    })
    {
      const split=x(julyHours)
      grid.append('line').attr('x1',split).attr('x2',split).attr('y1',top).attr('y2',bottom+3)
        .attr('stroke','#94604c').attr('stroke-dasharray','3 3')
      for(const [offset,tag] of [[0,'Jul 2024'],[julyHours,'Sep 2026']] as const){
        grid.append('text').attr('class','tick-text').attr('x',x(offset)+2).attr('y',122).text(tag)
      }
    }
    const toX=(_:number,i:number)=>x(i+.5-(i>julyHours?1:0))
    const areaPath=area<number>().defined(Number.isFinite).x(toX).y0(bottom).y1(v=>bottom-(bottom-top)*v)
    const linePath=line<number>().defined(Number.isFinite).x(toX).y(v=>bottom-(bottom-top)*v)
    animateProfile([ceiling,...r.hourly.map(n=>n/ceiling)],values=>{
      const profile=values.slice(1)
      const data=[...profile.slice(0,julyHours),NaN,...profile.slice(julyHours)]
      silhouette.attr('d',areaPath(data));outline.attr('d',linePath(data))
      const precision=values[0]<10?10:1
      labels.forEach((label,i)=>label.text(short(Math.round(values[0]*i/2*precision)/precision)))
    },animate)
    overlay.classed('full-domain',f.from===0 && f.to===hours)
    overlay.call(brush.extent([[42,top],[w-8,bottom]]))
    const range:[number,number]=[x(f.from),x(f.to)]
    const previous=brushSelection(overlay.node()!) as [number,number]|null
    if(!previous || previous.some((v,i)=>Math.abs(v-range[i])>.01)){
      overlay.interrupt()
      if(animate && previous && motionAllowed())overlay.transition().duration(profileDuration).ease(easeCubicInOut).call(brush.move,range)
      else overlay.call(brush.move,range)
    }
    svg.attr('aria-label','Hourly timeline. Selected range contains '+format(r.total)+' trips. Use the date fields to select with a keyboard.')
  }
  new ResizeObserver(()=>{
    const width=svg.node()!.clientWidth
    if(width!==drawnWidth)draw(drawnWidth===0)
  }).observe(svg.node()!)
  return {update(r:Result,f:Filters){
    current={r,f}
    if(dragging){
      svg.attr('aria-label','Hourly timeline. Selected range contains '+format(r.total)+' trips. Use the date fields to select with a keyboard.')
      return
    }
    draw(true)
  }}
}
