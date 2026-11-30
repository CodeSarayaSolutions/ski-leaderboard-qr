import {Rejected} from './receipt.mjs';

const sarajevo=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Sarajevo',year:'numeric',month:'2-digit',day:'2-digit'});
const bad=()=>new Rejected('Unesite ispravan datum rođenja.');
const leap=y=>y%4===0&&(y%100!==0||y%400===0);
export function validateDateOfBirth(value,completedAtMs){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw bad();
 const [y,m,d]=value.split('-').map(Number);
 const days=[31,leap(y)?29:28,31,30,31,30,31,31,30,31,30,31];
 if(y<1||m<1||m>12||d<1||d>days[m-1])throw bad();
 const p=Object.fromEntries(sarajevo.formatToParts(completedAtMs).map(x=>[x.type,x.value]));
 const finish=Number(p.year)*10000+Number(p.month)*100+Number(p.day);
 if(y*10000+m*100+d>finish)throw bad();
 const adultDay=m===2&&d===29&&!leap(y+18)?28:d;
 if((y+18)*10000+m*100+adultDay>finish)throw new Rejected('Za prijavu morate imati najmanje 18 godina na dan vožnje.');
 return value;
}
