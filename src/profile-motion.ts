import {easeCubicInOut, interpolateNumberArray, timer, type Timer} from 'd3'

export const profileDuration=360
export const motionAllowed=()=>!document.hidden && !document.body.classList.contains('motion-quiet') && !matchMedia('(prefers-reduced-motion: reduce)').matches

// Retarget from the last painted frame when another selection arrives mid-transition.
export function createProfileMotion(node:SVGSVGElement){
  let frame:number[]=[],destination:number[]=[]
  let running:Timer|undefined
  let drawFrame:(v:number[])=>void
  return (values:number[],paint:(v:number[])=>void,animate:boolean)=>{
    drawFrame=paint
    if(animate && running && destination.length===values.length && values.every((v,i)=>v===destination[i])){drawFrame(frame);return}
    running?.stop()
    running=undefined
    destination=values
    const from=values.map((_,i)=>frame[i]??0)
    function finish(){
      running?.stop()
      running=undefined
      frame=values
      drawFrame(frame)
    }
    if(!animate || !motionAllowed() || from.every((v,i)=>v===values[i])){finish();return}
    frame=from
    const interpolate=interpolateNumberArray(from,values)
    running=timer(elapsed=>{
      if(elapsed>=profileDuration || !motionAllowed() || !node.clientWidth){finish();return}
      frame=interpolate(easeCubicInOut(elapsed/profileDuration))
      drawFrame(frame)
    })
  }
}
