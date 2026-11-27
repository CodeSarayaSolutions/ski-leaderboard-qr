import {createHash} from 'node:crypto';
import documents from './legal-documents.json' with {type:'json'};
export const legalDocs = [
 {id:'velo-pravila', title:'Pravila nagradnog takmičenja', html:documents[0]},
 {id:'velo-privatnost', title:'Politika privatnosti', html:documents[1]},
 {id:'velo-zastita', title:'Zaštita ličnih podataka', html:documents[2]},
];
export const confirmations = {
 rules:{before:'Pročitao/la sam i prihvatam ',link:'Pravila nagradnog takmičenja',after:'.'},
 data:{before:'Dajem saglasnost za obradu podataka potrebnih za učešće u takmičenju, u skladu s ',privacy:'Politikom privatnosti',between:' i dokumentom ',protection:'Zaštita ličnih podataka',after:'.'},
};
const hash = x => createHash('sha256').update(x).digest('hex');
export const versions = Object.fromEntries(legalDocs.map(d=>[d.id,hash(d.html)]));
export const bundle = hash(JSON.stringify([versions,confirmations]));
export const approvedFor = env => !!env.EVENT_ID && env.LEGAL_APPROVED_EVENT === env.EVENT_ID && env.LEGAL_APPROVED_BUNDLE === bundle;
