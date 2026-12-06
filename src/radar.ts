import {easeCubicOut,select} from 'd3'
import {type CityReference,type Filters,type Result,type View} from './model'

const ranges=['00–04','04–08','08–12','12–16','16–20','20–24']
const angles=ranges.map((_,i)=>Math.PI*(i/3-.5))
const point=(i:number,r:number)=>[96+Math.cos(angles[i])*r,82+Math.sin(angles[i])*r]
const polygon=(values:number[],outer:number)=>values.map((value,i)=>point(i,57*value/outer).join(',')).join(' ')

function bandShares(profile:number[],view?:View){
  const counts=Array<number>(6).fill(0)
  profile.forEach((n,h)=>{
    if(view && (h<view.start || h>=view.end || view.frame>=0 && view.frame!==h))return
    counts[Math.floor(h/4)]+=n
  })
  const total=counts.reduce((a,b)=>a+b,0)
  return {total,shares:counts.map(n=>total?100*n/total:0)}
}

export function createRadar(reference:CityReference){
  const toggle=document.getElementById('radar-toggle')!,body=document.getElementById('radar-body')!
  const compact=matchMedia('(min-width:761px) and (max-height:849px), (min-width:761px) and (max-width:1100px) and (max-height:950px)')
  let chosen=false
  function expand(open:boolean){body.hidden=!open;toggle.setAttribute('aria-expanded',String(open))}
  expand(!compact.matches)
  compact.addEventListener('change',()=>{if(!chosen)expand(!compact.matches)})
  toggle.onclick=()=>{chosen=true;expand(body.hidden)}
  const chart=select<SVGSVGElement,unknown>('#daypart-radar')
  const grid=chart.append('g').attr('class','radar-gridlines')
  for(const ring of [1/3,2/3,1])grid.append('polygon').attr('points',polygon(ranges.map(()=>ring),1))
  ranges.forEach((_,i)=>{
    const [x,y]=point(i,57),[tx,ty]=point(i,71)
    grid.append('line').attr('x1',96).attr('y1',82).attr('x2',x).attr('y2',y)
    chart.append('text').attr('x',tx).attr('y',ty+4).attr('text-anchor','middle').text(String(i*4).padStart(2,'0'))
  })
  const lines=[chart.append('polygon').attr('class','radar-selection'),chart.append('polygon').attr('class','radar-reference')]
  const table=select('#daypart-table tbody')
  const rows=ranges.map(range=>{
    const row=table.append('tr')
    row.append('th').attr('scope','row').text(range)
    return [row.append('td'),row.append('td')]
  })
  return function update(r:Result,f:Filters,v:View){
    const c=r.comparison,group=c
    const a=bandShares(r.profile,v)
    const b=c?bandShares(c.bProfile,v):bandShares(reference[f.clock].map(hour=>hour.trips))
    const names=group?[group.a,group.b]:['Selection','Citywide']
    const outer=Math.max(10,Math.ceil(Math.max(...a.shares,...b.shares)/10)*10)
    ;[a,b].forEach((record,idx)=>{
      const shape=lines[idx].interrupt()
      const coords=polygon(record.shares,outer)
      shape.attr('display',record.total?null:'none')
      if(shape.attr('points') && !document.body.classList.contains('motion-quiet') && !matchMedia('(prefers-reduced-motion: reduce)').matches)
        shape.transition().duration(220).ease(easeCubicOut).attr('points',coords)
      else shape.attr('points',coords)
      rows.forEach((row,i)=>row[idx].text(record.total?record.shares[i].toFixed(1)+'%':'—'))
    })
    select('#radar-a').text(names[0]);select('#radar-b').text(names[1])
    const peak=a.shares.indexOf(Math.max(...a.shares))
    select('#radar-read').text(a.total?names[0]+' peak · '+ranges[peak]+'h':'No trips in '+names[0].toLowerCase())
    select('#radar-scale').text('Outer ring · '+outer+'%')
    chart.attr('aria-label','Trip share across six local time intervals. '+names.join(' and ')+'. Exact shares in the adjacent table.')
  }
}
