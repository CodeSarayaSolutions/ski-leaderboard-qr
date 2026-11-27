import {bundle,confirmations,legalDocs} from '../../lib/legal.mjs';
import {legalVisibility} from '../../lib/legal-visibility';
import ScanForm from './scan-form';
import './legal.css';
export const dynamic='force-dynamic';
export default async function ScanPage(){
 const {approved,visible}=await legalVisibility();
 if(!visible)return <div lang="bs"><h1>Prijava rezultata</h1><p>Slanje rezultata trenutno nije omogućeno.</p></div>;
 return <ScanForm docs={legalDocs} wording={confirmations} version={bundle} approved={approved}/>;
}
