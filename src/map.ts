import { curveBundle, interpolateRgb, easeCubicInOut, easeCubicOut, geoIdentity, geoPath, line, max, scaleSqrt, select, zoom, zoomIdentity } from 'd3'
import type { FeatureCollection, MultiPolygon } from 'geojson'
import { boroughs, format, type Filters, type Manifest, type Result } from './model'

export type Geography = FeatureCollection<MultiPolygon, {name:string;borough:string}>
type Point = [number, number]
type Link = {start:Point; end:Point; origin:number; dest:number; n:number; title:string; key:string; delta:number}
const hubs:Point[] = [[-73.975,40.766],[-73.952,40.649],[-73.845,40.733],[-73.878,40.848],[-74.148,40.581]]
const colors = ['#b54b2f','#46727b','#c57b40','#54705d','#827572']
const positive='#ac492b',negative='#2f6979'
const warm=interpolateRgb('#f0eee6','#cb8e63'), cool=interpolateRgb('#eef1ec','#6898a4')
const volumeHeat=interpolateRgb('#edf2ef','#9eb8b0')
function shade(value:number,diff:boolean){
  const strength=Math.min(1,Math.log1p(Math.abs(value))/Math.log1p(diff?5000:100000))
  return (diff?(value<0?cool:warm):volumeHeat)(strength)
}
const longitudeScale = Math.cos(40.72*Math.PI/180)
const bundle = line<Point>().curve(curveBundle.beta(.88))
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('motion-quiet')

function pathSamples(path:SVGPathElement):Point[] {
  const length=path.getTotalLength()
  return Array.from({length:25},(_,i)=>{
    const p=path.getPointAtLength(i*length/24)
    return [p.x,p.y]
  })
}

export function createMap(geo:Geography, manifest:Manifest, choosePair:(i:number)=>void, chooseZone:(i:number)=>void) {
  const svg = select<SVGSVGElement,unknown>('#map')
  const tip = document.querySelector<HTMLElement>('#map-tip')!
  const defs = svg.append('defs')
  colors.forEach((color,i) => defs.append('marker').attr('id','arrow-'+i)
    .attr('viewBox','0 -4 9 8').attr('refX',8).attr('refY',0).attr('markerWidth',9).attr('markerHeight',8)
    .attr('markerUnits','userSpaceOnUse').attr('orient','auto').append('path').attr('d','M0,-3.3L8,0L0,3.3Z').attr('fill',color))
  const scene=svg.append('g'), landLayer=scene.append('g'), retiring=scene.append('g').attr('aria-hidden','true').attr('pointer-events','none'), routes=scene.append('g').attr('class','routes'), places=scene.append('g').attr('pointer-events','none')
  const target=scene.append('g').attr('class','tour-target').attr('pointer-events','none').attr('display','none')
  target.append('circle').attr('r',8).attr('fill','none').attr('stroke','#fff').attr('stroke-width',3)
  target.append('circle').attr('r',8).attr('fill','none').attr('stroke','#913e25')
  target.append('circle').attr('r',2.1).attr('fill','#913e25')
  const targetLabel=target.append('text').attr('class','target-name').attr('x',12).attr('y',-10)
  let watched=0
  const coastline=structuredClone(geo)
  for(const feat of coastline.features) for(const poly of feat.geometry.coordinates)
    for(const ring of poly) for(const pt of ring) pt[0]*=longitudeScale
  const projection=geoIdentity().reflectY(true), path=geoPath(projection)
  const center = new Map<number,Point>()
  const projected=(pt:Point):Point=>projection([pt[0]*longitudeScale,pt[1]])!
  let hoverCandidate:Element|null=null, highlighted:Element|null=null
  let hoverTimer:ReturnType<typeof setTimeout>|undefined
  let movingCamera=false
  function hide(){
    clearTimeout(hoverTimer)
    hoverCandidate=null
    highlighted?.classList.remove('map-hover')
    highlighted=null
    if(!tip.hidden)tip.hidden=true
  }
  function inspect(event:PointerEvent){
    if(movingCamera || event.buttons || event.pointerType==='touch')return
    const node=(event.target as Element).closest('.zone-shape, .route')
    if(node===hoverCandidate)return
    clearTimeout(hoverTimer)
    hoverCandidate=node
    if(node===highlighted)return
    // Keep the last stable reading while the pointer crosses tightly packed routes.
    hoverTimer=setTimeout(()=>{
      if(!node || !node.isConnected || !current){hide();return}
      const comparison=!!current.r.comparison
      let name:string,value:number
      if(node.classList.contains('route')){
        const flow=select<Element,Link>(node).datum()
        name=flow.title;value=flow.delta
      }else{
        const zone=select<Element,Geography['features'][number]>(node).datum()
        name=zone.properties.name
        value=(current.r.comparison?.deltaHeat??current.r.heatZones)[Number(zone.id)]
      }
      highlighted?.classList.remove('map-hover')
      node.classList.add('map-hover')
      highlighted=node
      tip.textContent=name+' · '+(comparison && value>0?'+':'')+format(Math.round(value*10)/10)+
        (comparison?' trips/day difference':value===1?' trip':' trips')
      if(tip.hidden)tip.hidden=false
    },100)
  }
  svg.on('pointermove.inspect',inspect).on('pointerleave.inspect pointercancel.inspect',hide)
  const zones=landLayer.selectAll('path').data(coastline.features).join('path').attr('class','zone-shape').attr('fill','#edf2ef')
    .on('click',(_,d)=>{hide();chooseZone(Number(d.id))})
  const camera=zoom<SVGSVGElement,unknown>().scaleExtent([1,8])
    .filter(e=>e.type!=='wheel' && e.type!=='dblclick' && !e.button)
    .on('start.inspect',()=>{movingCamera=true;hide()})
    .on('end.inspect',()=>{movingCamera=false})
    .on('zoom',e=>{
      scene.attr('transform',e.transform.toString()).style('--map-k',e.transform.k)
      const at=center.get(watched)
      if(at)target.attr('transform','translate('+at+') scale('+1/e.transform.k+')')
    })
  svg.call(camera)
  function zoomTo(factor:number) {
    const t=svg.transition().duration(reduced()?0:260).ease(easeCubicOut)
    if(factor)t.call(camera.scaleBy,factor)
    else t.call(camera.transform,zoomIdentity)
  }
  document.getElementById('zoom-in')!.onclick=()=>zoomTo(1.55)
  document.getElementById('zoom-out')!.onclick=()=>zoomTo(1/1.55)
  document.getElementById('zoom-reset')!.onclick=()=>zoomTo(0)
  let current:{r:Result;f:Filters}|undefined, bundled=false
  let lightTimer:ReturnType<typeof setTimeout>|undefined
  function retractRoutes(clock:Filters['clock']){
    retiring.selectAll('*').remove()
    if(reduced())return
    const ghost=retiring.append('g').attr('class','retiring-routes')
    const end=clock==='pickup'?1:-1
    routes.selectAll<SVGPathElement,Link>('.ribbon').each(function(){
      const growth=this.getAnimations().find(a=>a.id==='flow-growth')
      const progress=growth?.effect?.getComputedTiming().progress
      const offset=growth?end*(1-(progress??0)):0
      const path=this.cloneNode(false) as SVGPathElement
      path.setAttribute('pathLength','1')
      ghost.node()!.append(path)
      path.animate([{strokeDashoffset:String(offset)},{strokeDashoffset:String(end)}],
        {id:'flow-retract',duration:160,easing:'cubic-bezier(.45,.05,.82,.5)',fill:'forwards'})
    })
    const fade=ghost.node()!.animate([{opacity:.78},{opacity:0}],{duration:165,easing:'ease-in',fill:'forwards'})
    fade.onfinish=()=>ghost.remove()
  }
  function focusZone(id:number,animate:boolean){
    watched=id
    const pt=center.get(id)
    if(!pt){target.attr('display','none');return}
    targetLabel.text(manifest.zones[id].name)
    const {width:w,height:h}=svg.node()!.getBoundingClientRect()
    if(!w || !h)return
    const compact=w<650,k=compact?1.55:1.68
    const transform=zoomIdentity.translate(w*.48,h*(compact?.40:.49)).scale(k).translate(-pt[0],-pt[1])
    target.attr('display',null).attr('transform','translate('+pt+') scale('+1/k+')')
    svg.interrupt()
    if(animate && !reduced())svg.transition().duration(610).ease(easeCubicInOut).call(camera.transform,transform)
    else svg.call(camera.transform,transform)
  }
  function drawRoutes(animate=false,morph=false,grow=false) {
    if(!current)return
    const {r,f}=current, cmp=r.comparison
    const anchors=hubs.map(projected)
    const links:Link[]=[]
    const data=cmp?.deltaFlows??r.mapFlows
    for(const flow of data){
      const a=center.get(flow.o),b=center.get(flow.d)
      if(!a || !b)continue
      const orig=manifest.zones[flow.o],dest=manifest.zones[flow.d]
      links.push({start:a,end:b,origin:boroughs.indexOf(orig.borough),dest:boroughs.indexOf(dest.borough),
        n:Math.abs(flow.n),delta:flow.n,key:flow.o+'-'+flow.d,title:orig.name+' → '+dest.name})
    }
    const width=scaleSqrt().domain([0,max(links,d=>d.n) || 1]).range([.32,3.5])
    const color=(d:Link)=>cmp?(d.delta<0?negative:positive):colors[d.origin]
    const lineFor=(d:Link)=>{
      const [x,y]=d.start,[u,v]=d.end,dx=u-x,dy=v-y
      if(bundled) {
        const hubA=anchors[d.origin],hubB=anchors[d.dest], corridor=projected([-73.957,40.723])
        const mix=(a:Point,b:Point,k:number):Point=>[a[0]*(1-k)+b[0]*k,a[1]*(1-k)+b[1]*k]
        const a=mix(hubA,corridor,.44),b=mix(hubB,corridor,.44)
        const len=Math.hypot(dx,dy) || 1
        for(const p of [a,b]){p[0]-=3*dy/len;p[1]+=3*dx/len}
        return bundle([d.start,a,b,d.end])!
      }
      return 'M'+x+','+y+' Q'+((x+u)/2-dy*.20)+','+((y+v)/2+dx*.20)+' '+u+','+v
    }
    const groups=routes.selectAll<SVGGElement,Link>('g.route').data(links,d=>d.key).join(
      enter=>{
        const g=enter.append('g').attr('class','route')
        g.append('path').attr('class','ribbon').attr('pathLength',1)
        g.append('path').attr('class','bearing').attr('pointer-events','none')
        g.append('path').attr('class','route-hit')
        return g
      },
      update=>update,exit=>exit.remove()).order()
    // Limit simultaneous beacons to the busiest routes, while retaining every mapped line.
    groups.each(function(d,i){
      const beacon=select(this).selectAll<SVGGElement,Link>('g.traveller').data(i<36?[d]:[]).join(enter=>{
        const group=enter.append('g').attr('class','traveller').attr('aria-hidden','true').attr('pointer-events','none')
        for(const cls of ['signal-rim','signal-core'])group.append('path').attr('class',cls).attr('pathLength',100)
        return group
      })
      beacon.style('--travel-time',(1000+(i%7)*82)+'ms').style('--travel-delay',(i%11)*27+'ms')
    })
    const ribbons=groups.select<SVGPathElement>('.ribbon').interrupt().attr('stroke',color)
      .attr('stroke-opacity',.78).attr('stroke-width',d=>width(d.n))
    if(grow && !reduced()){
      const distance=(d:Link)=>Math.hypot(d.end[0]-d.start[0],d.end[1]-d.start[1])
      const longest=max(links,distance) || 1
      ribbons.attr('pathLength',1).each(function(link,index){
        const reach=distance(link)/longest
        const delay=55+45*reach,duration=240+130*reach
        this.getAnimations().filter(a=>a.id==='flow-growth').forEach(a=>a.cancel())
        // A negative offset reveals an arrival from its selected destination back to the origin.
        this.animate([{strokeDasharray:'1 1',strokeDashoffset:f.clock==='pickup'?'1':'-1'},
          {strokeDasharray:'1 1',strokeDashoffset:'0'}],
          {id:'flow-growth',duration,delay,fill:'backwards',easing:'cubic-bezier(.20,.79,.26,1)'})
        const arrow=this.parentElement?.querySelector('.bearing')
        if(arrow && index<6)arrow.animate([{opacity:0},{opacity:1}],
          {id:'flow-bearing',delay:delay+duration*.48,duration:90,fill:'backwards'})
      })
    }
    groups.selectAll<SVGPathElement,Link>('.traveller path').each(function(){
      const link=select(this.parentNode as SVGGElement).datum() as Link
      this.setAttribute('d',lineFor(link))
    })
    if(morph && !reduced()){
      ribbons.transition().duration(380).ease(easeCubicOut).attrTween('d',function(d){
        const before=pathSamples(this),target=lineFor(d)
        const guide=document.createElementNS('http://www.w3.org/2000/svg','path')
        guide.setAttribute('d',target)
        const after=pathSamples(guide)
        const signals=this.parentElement!.querySelectorAll('.traveller path')
        return t=>{
          const shape=t===1?target:'M'+before.map(([x,y],i)=>
            (x+(after[i][0]-x)*t)+','+(y+(after[i][1]-y)*t)).join('L')
          signals.forEach(signal=>signal.setAttribute('d',shape))
          return shape
        }
      })
    }else ribbons.attr('d',lineFor)
    groups.select('.route-hit').attr('d',lineFor).attr('stroke-width',d=>Math.max(width(d.n),5))
    groups.select<SVGPathElement>('.bearing').interrupt().each(function(d,i){
      const mark=select(this)
      if(i>=6){mark.attr('d',null);return}
      const guide=this.parentElement!.querySelector<SVGPathElement>('.route-hit')!
      const length=guide.getTotalLength()
      if(length<18){mark.attr('d',null);return}
      const pt=guide.getPointAtLength(length*.62),next=guide.getPointAtLength(length*.62+1)
      const angle=180*Math.atan2(next.y-pt.y,next.x-pt.x)/Math.PI
      mark.attr('d','M-2.5,-2.5L1,0L-2.5,2.5').attr('fill','none').attr('stroke',color(d))
        .attr('stroke-width',1.5).attr('transform','translate('+pt.x+','+pt.y+') rotate('+angle+')').attr('opacity',1)
      if(morph && !reduced())mark.attr('opacity',0).transition().delay(240).duration(130).attr('opacity',1)
    })
    groups.on('click',(_,d)=>{hide();choosePair(d.origin*5+d.dest)})
    routes.selectAll('path.focus-line').remove()
    if(animate && !f.zone && !grow && !morph && links.length && !reduced() && !svg.node()!.closest('.playing')) {
      const trace=routes.append('path').attr('class','focus-line').attr('pathLength',1).attr('d',lineFor(links[0]))
      trace.on('animationend',()=>trace.remove())
    }
    zones.attr('fill',d=>shade((cmp?.deltaHeat??r.heatZones)[Number(d.id)]??0,!!cmp))
      .classed('selected-zone',d=>Number(d.id)===f.zone)
    places.selectAll('*').remove()
    const offsets:Point[]=[[-9,-10],[1,16],[8,-8],[5,-9],[-2,16]]
    boroughs.forEach((s,i)=>{
      const [x,y]=anchors[i]
      places.append('circle').attr('class','locator').attr('cx',x).attr('cy',y).attr('r',2.2)
      places.append('text').attr('class','map-label').attr('x',x+offsets[i][0]).attr('y',y+offsets[i][1])
        .attr('text-anchor',i===0?'end':i===2?'start':'middle').text(s)
    })
    const [wx,wy]=projected([-74.012,40.578])
    places.append('text').attr('class','water').attr('x',wx).attr('y',wy).attr('text-anchor','middle').text('Lower New York Bay')
    const visible=links.reduce((sum,l)=>sum+l.n,0),part=r.total?(100*visible/r.total).toFixed(1):'0.0'
    document.getElementById('map-legend')!.textContent=links.length+' zone routes · '+(cmp?'ranked by absolute daily change':part+'% of selected trips')
    document.getElementById('map-peak')!.textContent=links.length?format(Math.round(links[0].n*10)/10)+(cmp?' trips/day':' trips'):'0 trips'
  }
  function layout() {
    const {width:w,height:h}=svg.node()!.getBoundingClientRect()
    if(!w || !h)return
    svg.attr('viewBox','0 0 '+w+' '+h)
    const compact=w<650
    const reserved=compact?0:Math.min(295,w*.27)
    projection.fitExtent([[compact?15:Math.min(140,w*.13),compact?64:15],[w-reserved-18,h-(compact?166:16)]],coastline)
    zones.attr('d',d=>path(d))
    for(const z of coastline.features)center.set(Number(z.id),path.centroid(z))
    camera.translateExtent([[-w*.35,-h*.35],[w*1.35,h*1.35]])
    drawRoutes()
    if(watched)focusZone(watched,false)
  }
  new IntersectionObserver(([entry])=>routes.classed('signals-offscreen',!entry.isIntersecting)).observe(svg.node()!)
  new ResizeObserver(layout).observe(svg.node()!)
  layout()
  return {
    update(r:Result,f:Filters){
      const grow=f.zone!==0 && (f.zone!==current?.f.zone || f.clock!==current?.f.clock)
      const changed=(current?.f.zone??0)!==f.zone || grow
      if(changed){
        clearTimeout(lightTimer)
        retractRoutes(current?.f.clock??f.clock)
        routes.selectAll('*').remove()
        routes.classed('signals-ready',false).classed('entering-place',true)
        focusZone(f.zone,true)
        if(!f.zone || !center.has(f.zone))zoomTo(0)
      }
      current={r,f};hide();drawRoutes(true,false,grow)
      if(changed){
        const light=()=>routes.classed('entering-place',false).classed('signals-ready',!!f.zone)
        if(grow && !reduced())lightTimer=setTimeout(light,470)
        else light()
      }
    },
    setBundle(on:boolean){if(bundled===on)return;bundled=on;drawRoutes(true,true)},
    hasZone(id:number){return center.has(id)},
    stopWatching(){svg.interrupt()},
    core(){
      const {width:w,height:h}=svg.node()!.getBoundingClientRect(),pt=projected([-73.955,40.75])
      const transform=zoomIdentity.translate(w*(w<650?.5:.46),h*(w<650?.38:.47)).scale(2.6).translate(-pt[0],-pt[1])
      svg.transition().duration(reduced()?0:420).ease(easeCubicOut).call(camera.transform,transform)
    },
    fit(){zoomTo(0)}
  }
}
