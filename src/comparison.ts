import {brushX, brushSelection, easeCubicInOut, line, max, pointer, scaleLinear, select, type D3BrushEvent} from 'd3'
import {createProfileMotion,motionAllowed,profileDuration} from './profile-motion'
import { format, short, type Result, type View} from './model'

export const daily=(n:number)=>format(Math.round(n*10)/10)
export const signed=(n:number)=> (n>0?'+':n<0?'−':'')+daily(Math.abs(n))
export function createComparisonTimeline(choose:(start:number,end:number,live?:boolean)=>void){
  const svg=select<SVGSVGElement,unknown>('#compare-time').attr('preserveAspectRatio','none'), axes=svg.append('g'),delta=svg.append('g')
  const lines=svg.append('g'),position=svg.append('rect').attr('fill','#ba765e').attr('opacity',.16)
  const animateProfile=createProfileMotion(svg.node()!)
  const overlay=svg.append('g').attr('class','brush')
  const x=scaleLinear().domain([0,24])
  let current:{r:Result;v:View}|undefined, dragging=false
  const read=document.getElementById('hour-read')!
  function snapHours(sel:[number,number]|null):[number,number]{
    const a=sel?Math.min(23,Math.max(0,Math.round(x.invert(sel[0])))):0
    return [a,sel?Math.min(24,Math.max(a+1,Math.round(x.invert(sel[1])))):24]
  }
  const selection=brushX<unknown>().handleSize(5).on('brush',e=>{
    if(!e.sourceEvent || !current || !e.selection)return
    dragging=true
    const [a,b]=snapHours(e.selection as [number,number])
    overlay.classed('full-domain',a===0 && b===24)
    choose(a,b,true)
  }).on('end',(e:D3BrushEvent<unknown>)=>{
    if(!e.sourceEvent || !current)return
    dragging=false
    const [a,b]=snapHours(e.selection as [number,number]|null)
    overlay.classed('full-domain',a===0 && b===24)
    overlay.call(selection.move,[x(a),x(b)])
    choose(a,b,false)
  })
  let drawnWidth=0
  function draw(animate=false){
    if(!current || !current.r.comparison)return
    if(!svg.node()!.clientWidth){drawnWidth=0;return}
    const {r,v}=current,c=r.comparison!,g=c
    const width=svg.node()!.clientWidth
    drawnWidth=width
    svg.attr('viewBox','0 0 '+width+' 156')
    x.range([48,width-12])
    const a=r.profile.map(n=>n/g.daysA),b=c.bProfile.map(n=>n/g.daysB),diff=a.map((n,i)=>n-b[i])
    const y=scaleLinear([0,Math.max(1,...a,...b)],[83,7]).nice(3)
    const ceiling=y.domain()[1],mag=max(diff.map(Math.abs))||1,zero=113.5
    axes.selectAll('*').remove()
    const labels=[0,.5,1].map(fraction=>{
      const level=83-76*fraction
      axes.append('line').attr('x1',48).attr('x2',width-12).attr('y1',level).attr('y2',level).attr('stroke','#d6e0db')
      return axes.append('text').attr('class','tick-text').attr('x',42).attr('y',level+4).attr('text-anchor','end')
    })
    axes.append('line').attr('x1',48).attr('x2',width-12).attr('y1',zero).attr('y2',zero).attr('stroke','#aebbb8')
    axes.append('text').attr('class','tick-text').attr('x',42).attr('y',zero+4).attr('text-anchor','end').text('Δ 0')
    for(const h of [0,4,8,12,16,20,23])axes.append('text').attr('class','tick-text').attr('x',x(h+.5)).attr('y',151)
      .attr('text-anchor','middle').text(String(h).padStart(2,'0'))
    const path=line<number>().x((_,h)=>x(h+.5)).y(v=>83-76*v)
    const curves=lines.selectAll<SVGPathElement,number[]>('path').data([a,b]).join('path').attr('fill','none')
      .attr('stroke',(_,i)=>i?'#326778':'#ad4829').attr('stroke-width',2).attr('stroke-dasharray',(_,i)=>i?'5 3':null)
    const bars=delta.selectAll<SVGRectElement,number>('rect').data(diff).join('rect').attr('x',(_,h)=>x(h+.13)).attr('width',x(.74)-x(0))
    animateProfile([ceiling,...a.map(n=>n/ceiling),...b.map(n=>n/ceiling),...diff.map(n=>n/mag)],values=>{
      labels.forEach((label,i)=>label.text(short(Math.round(values[0]*i/2*10)/10)))
      curves.attr('d',(_,i)=>path(values.slice(1+i*24,25+i*24)))
      bars.attr('y',(_,i)=>zero-Math.max(0,values[49+i])*18.5).attr('height',(_,i)=>Math.abs(values[49+i])*18.5)
        .attr('fill',(_,i)=>values[49+i]<0?'#326778':'#ad4829')
    },animate)
    const prior=position.attr('display')!=='none' && position.attr('x')!==null
    position.interrupt().attr('display',v.frame<0?'none':null).attr('width',x(1)-x(0)).attr('y',4).attr('height',130)
    if(animate && prior && v.frame>=0 && motionAllowed())position.transition().duration(profileDuration).ease(easeCubicInOut).attr('x',x(v.frame))
    else position.attr('x',x(v.frame))
    overlay.classed('full-domain',v.start===0 && v.end===24)
    overlay.call(selection.extent([[48,4],[width-12,135]]))
    const range:[number,number]=[x(v.start),x(v.end)]
    const previous=brushSelection(overlay.node()!) as [number,number]|null
    if(!previous || previous.some((n,i)=>Math.abs(n-range[i])>.01)){
      overlay.interrupt()
      if(animate && previous && motionAllowed())overlay.transition().duration(profileDuration).ease(easeCubicInOut).call(selection.move,range)
      else overlay.call(selection.move,range)
    }
    read.classList.remove('inspecting')
    svg.on('pointermove',e=>{
      read.classList.add('inspecting')
      const h=Math.max(0,Math.min(23,Math.floor(x.invert(pointer(e,svg.node())[0]))))
      read.textContent=String(h).padStart(2,'0')+':00 · '+g.a+' '+daily(a[h])+' · '+g.b+' '+daily(b[h])+' · Δ '+signed(diff[h])
    }).on('pointerleave',()=>{read.classList.remove('inspecting');read.textContent='New York local time'})
  }
  new ResizeObserver(()=>{
    const width=svg.node()!.clientWidth
    if(width!==drawnWidth)draw(drawnWidth===0)
  }).observe(svg.node()!)
  return {update(r:Result,v:View){
    current={r,v:{...v}}
    if(dragging)return
    draw(true)
  }}
}
