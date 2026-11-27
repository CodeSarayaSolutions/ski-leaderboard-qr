import {headers} from 'next/headers';
import {approvedFor} from './legal.mjs';
export async function legalVisibility() {
 if(approvedFor(process.env))return {approved:true,visible:true};
 const token=process.env.INTERNAL_LOOPBACK_TOKEN;
 const local=process.env.ADMIN_MODE==='local'&&!!token&&(await headers()).get('x-internal-loopback')===token;
 return {approved:false,visible:local};
}
