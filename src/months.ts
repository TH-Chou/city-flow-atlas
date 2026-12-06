// Positions in the brush count observed hours, in chronological order.
export const months=[
  {key:'2024-07',name:'July',label:'July 2024',days:31,holiday:4,directory:''},
  {key:'2026-09',name:'September',label:'September 2026',days:30,holiday:7,directory:'2026-09/'}
] as const
export const dates=months.flatMap(month=>Array.from({length:month.days},(_,i)=>{
  const day=i+1,iso=month.key+'-'+String(day).padStart(2,'0')
  const weekday=new Date(iso+'T12:00:00Z').getUTCDay()
  return {month,day,iso,weekday,weekend:weekday===0 || weekday===6,
    holiday:day===month.holiday,label:month.name+' '+day+', '+month.key.slice(0,4)}
}))
export const totalHours=dates.length*24
export const julyHours=months[0].days*24
export const cohorts={
  week:{a:'Weekends',b:'Weekdays',daysA:dates.filter(d=>d.weekend).length,daysB:dates.filter(d=>!d.weekend && !d.holiday).length},
  holiday:{a:'July 4',b:'Other Thursdays',daysA:1,daysB:dates.filter(d=>d.month===months[0] && d.weekday===4 && !d.holiday).length}
}
