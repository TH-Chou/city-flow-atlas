import {select} from 'd3'
import {codes,format,windowLabel,type Filters,type Manifest,type Result,type View} from './model'
import {daily,signed} from './comparison'

const reachLabels=['Same zone','Other zone in borough','Cross-borough']
function breakdown(matrix:number[],within:number,total:number,pair:number){
  const local=matrix.reduce((sum,n,i)=>sum+(i%6===0 && (pair<0 || pair===i)?n:0),0)
  return [within,local-within,total-local]
}

export function createConnections(
  manifest:Manifest,
  spotlight?:(originId:number,destId?:number)=>void,
  chooseZone?:(id:number)=>void
){
  const partners=select('#partner-list'),mix=select('#mix-bars'),table=select('#mix-table')
  const ids=Object.keys(manifest.zones).map(Number)
  const rows=table.select('tbody').selectAll('tr').data(reachLabels).join('tr')
  rows.append('th').attr('scope','row').text(d=>d)
  return function update(r:Result,f:Filters,v:View){
    const c=r.comparison,g=c
    const place=f.zone?manifest.zones[f.zone].name:'All zones'
    const period=g?g.a+' vs '+g.b:windowLabel(f)
    const clock=(h:number)=>String(h).padStart(2,'0')+':00'
    const hour=v.frame>=0?clock(v.frame):g && (v.start!==0 || v.end!==24)?clock(v.start)+'–'+clock(v.end):''
    const pair=f.pair<0?'':codes[Math.floor(f.pair/5)]+' → '+codes[f.pair%5]
    const clockName=f.clock==='pickup'?'Departures':'Arrivals'
    select('#connection-scope').text([place,pair,clockName,period,hour].filter(Boolean).join(' · '))
    const ranked=ids.map(id=>{
      const a=r.partnerZones[id],b=c?.bPartnerZones[id]??0
      return {id,a,b,value:g?a/g.daysA-b/g.daysB:a}
    }).filter(z=>z.a || z.b).sort((x,y)=>Math.abs(y.value)-Math.abs(x.value) || y.a-x.a || x.id-y.id).slice(0,6)
    select('#partners-title').text((g?'Change in ':'Top ')+(f.clock==='pickup'?'destinations':'origins'))
    select('#partner-unit').text(g?'Δ trips / day':'Trips')
    const max=Math.max(...ranked.map(z=>Math.abs(z.value)),1)
    const rank=partners.classed('differences',!!g).selectAll<HTMLDivElement,typeof ranked[number]>('.partner-row')
      .data(ranked,z=>z.id).join(enter=>{
        const row=enter.append('div').attr('class','partner-row').attr('role','listitem').attr('tabindex',0)
        row.append('span').attr('class','partner-name')
        row.append('span').attr('class','partner-track').attr('aria-hidden','true').append('i')
        row.append('span').attr('class','partner-value')
        return row
      }).order()
    rank.select('.partner-name').text(z=>manifest.zones[z.id].name)
    rank.select('.partner-value').text(z=>g?signed(z.value):format(z.a))
    rank.select('.partner-track i').style('width',z=>(g?50:100)*Math.abs(z.value)/max+'%')
      .classed('negative',z=>z.value<0)
    const details=(z:typeof ranked[number])=>manifest.zones[z.id].name+' · '+(g?
      g.a+' '+daily(z.a/g.daysA)+' · '+g.b+' '+daily(z.b/g.daysB)+' trips/day':
      format(z.a)+' trips · '+(100*z.a/r.total).toFixed(1)+'% of selection')
    const footer=select('#partner-foot')
    const foot=ranked.length?(g?'Ranked by absolute daily difference.':'Top '+ranked.length+' account for '+(100*ranked.reduce((sum,z)=>sum+z.a,0)/r.total).toFixed(1)+'% of trips.'):'No trips in this selection.'
    const showOnMap=(id:number)=>{
      if(!spotlight)return
      if(!f.zone || f.zone===id)spotlight(id)
      else if(f.clock==='pickup')spotlight(f.zone,id)
      else spotlight(id,f.zone)
    }
    rank.attr('title',details).attr('aria-label',details)
      .on('pointerenter focus',(_,z)=>{footer.text(details(z));showOnMap(z.id)})
      .on('pointerleave blur',()=>{footer.text(foot);spotlight?.(0)})
      .on('click',(_,z)=>{if(!chooseZone)return;spotlight?.(0);chooseZone(z.id)})
      .on('keydown',(event:KeyboardEvent,z)=>{
        if(event.key!=='Enter' && event.key!==' ')return
        event.preventDefault()
        if(!chooseZone)return
        spotlight?.(0);chooseZone(z.id)
      })
    footer.text(foot)
    const groups=[{name:g?.a??'Selection',total:r.total,counts:breakdown(r.matrix,r.withinZone,r.total,f.pair)}]
    if(g && c)groups.push({name:g.b,total:c.bTotal,counts:breakdown(c.bMatrix,c.bWithinZone,c.bTotal,f.pair)})
    const bars=mix.selectAll<HTMLDivElement,typeof groups[number]>('.mix-row').data(groups).join(enter=>{
      const row=enter.append('div').attr('class','mix-row')
      row.append('div').attr('class','mix-label')
      row.append('div').attr('class','mix-track').attr('aria-hidden','true')
      return row
    })
    bars.select('.mix-label').text(group=>group.name+' · '+format(group.total)+' trips')
    bars.select('.mix-track').selectAll('i').data(group=>group.counts.map(n=>group.total?n/group.total:0))
      .join('i').style('width',v=>100*v+'%')
    table.select('thead').selectAll('tr').data([groups]).join('tr').selectAll('th')
      .data(['Reach',...groups.map(x=>x.name)]).join('th').attr('scope','col').text(d=>d)
    rows.selectAll('td').data((_,idx)=>groups.map(group=>({n:group.counts[idx],total:group.total}))).join('td')
      .attr('title',v=>format(v.n)+' trips').text(v=>v.total?(100*v.n/v.total).toFixed(1)+'%':'—')
  }
}
