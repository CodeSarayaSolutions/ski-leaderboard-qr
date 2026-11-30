import {contacts,Rejected,validate} from './receipt.mjs';
import {validateDateOfBirth} from './date-of-birth.mjs';
import {approvedFor,bundle,versions} from './legal.mjs';
export async function submitWithLegal(body,repo,options,env=process.env) {
 if (!approvedFor(env)||options.event!==env.EVENT_ID) throw new Rejected('Slanje rezultata trenutno nije omogućeno.',503);
 if (Object.keys(body).sort().join(',')!=='dateOfBirth,email,legal,phone,receipt') throw new Rejected('Potvrdite dokumente prije slanja rezultata.');
 const proof=body.legal;
 if (!proof||typeof proof!=='object'||Array.isArray(proof)||Object.keys(proof).sort().join(',')!=='data,rules,version'||proof.rules!==true||proof.data!==true) throw new Rejected('Potvrdite oba polja prije slanja rezultata.');
 if (proof.version!==bundle) throw new Rejected('Dokumenti su ažurirani. Ponovo skenirajte QR kod.',409);
 const c=contacts(body.email,body.phone);
 const {payload,hash,saved}=await validate(body.receipt,repo,options);
 if (!saved) {
  const dateOfBirth=validateDateOfBirth(body.dateOfBirth,payload.at);
  await repo.insertWithLegal(payload,hash,{...c,dateOfBirth},{bundle,rules:versions['velo-pravila'],privacy:versions['velo-privatnost'],protection:versions['velo-zastita']});
 }
 return {saved:true};
}
