import {dates,totalHours} from './months'
export const boroughs = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island']
export const codes = ['MN', 'BK', 'QN', 'BX', 'SI']
export type Clock = 'pickup' | 'dropoff'
export interface Filters {
  clock: Clock
  day: 'all' | 'weekday' | 'weekend'
  period: 'all' | 'day' | 'night' | 'late' | 'evening'
  noAirports: boolean
  zone: number
  pair: number
  from: number
  to: number
}
export const initial: Filters = {clock:'pickup', day:'all', period:'all', noAirports:false, zone:0, pair:-1, from:0, to:totalHours}
export interface Manifest {raw:number; retained:number; hours:number; base:number; counts:Record<Clock, number>; zones:Record<number,{name:string;borough:string}>}
export type CompareMode='week'|'holiday'
export interface View {mode:CompareMode|'overview'; start:number; end:number; frame:number}
export const overview:View={mode:'overview',start:0,end:24,frame:-1}
export function eligiblePeriod(period:Filters['period'],h:number){
  const day=h>=7 && h<19
  return period==='all' || period==='day' && day || period==='night' && !day || period==='late' && h>=22 || period==='evening' && h>=18 && h<21
}
export function eligibleDay(day:number,type:Filters['day']){
  const date=dates[day]
  return type==='all' || (type==='weekend'?date.weekend:!date.weekend && !date.holiday)
}
export type MapFlow=Flow & {a?:number;b?:number}
export interface Comparison {
  a:string; b:string; daysA:number; daysB:number
  mode:CompareMode; bTotal:number; bCity:number; bWithinZone:number; bPartnerZones:number[]; bMatrix:number[]; bProfile:number[]
  deltaZones:number[]; deltaHeat:number[]; deltaFlows:MapFlow[]
}
export interface Flow {o:number; d:number; n:number}
export interface Totals {trips:number; cents:number; seconds:number}
export interface JourneyStats {
  hours:Totals[]
  routes:(Flow & Totals)[]
}
export type CityReference=Record<Clock,Totals[]>
export interface Result {
  matrix:number[]; hourly:number[]; total:number; scope:number; city:number
  flows:Flow[]; activeHours:number; withinZone:number
  mapFlows:MapFlow[]; tourZones:number[]; heatZones:number[]; partnerZones:number[]; zoneTotals:number[]; profile:number[]; contextHourly:number[]; comparison?:Comparison
  journeys?:JourneyStats
  analysisError?:string
}
export type Query = {id:number; filters:Filters; manifest:Manifest; analysis?:boolean; view?:View}
export type Answer = {id:number; result?:Result; error?:string}
export const format = (v:number) => v.toLocaleString('en-US')
export const short = (n:number) => n >= 1e6 ? (n/1e6).toFixed(2)+'m' : n >= 1000 ? (n/1000).toFixed(n>=100000?0:1)+'k' : String(n)
export function windowLabel(f:Filters) {
  const left=dates[Math.floor(f.from/24)],right=dates[Math.floor((f.to-1)/24)]
  const time=(n:number)=>String(n).padStart(2,'0')+':00'
  if(left.month!==right.month){
    if(f.from===0 && f.to===totalHours)return 'Jul 2024 + Sep 2026'
    return left.label+(f.from%24?' '+time(f.from%24):'')+' – '+right.label+(f.to%24?' '+time(f.to%24):'')
  }
  if(f.from%24 || f.to%24)return left.label+' '+time(f.from%24)+' – '+(left===right?'':right.label+' ')+time(f.to%24||24)
  return left===right?left.label:left.month.name+' '+left.day+'–'+right.day+', '+left.month.key.slice(0,4)
}
