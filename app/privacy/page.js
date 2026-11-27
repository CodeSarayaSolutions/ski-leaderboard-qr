import Documents from '../scan/documents';import {legalDocs} from '../../lib/legal.mjs';import {legalVisibility} from '../../lib/legal-visibility'; import '../scan/legal.css';
export const dynamic='force-dynamic';
export default async function Privacy(){const {approved,visible}=await legalVisibility();if(!visible)return <p lang="bs">Dokumenti će biti dostupni nakon odobrenja.</p>;return <div lang="bs">{!approved&&<p className="velo-draft">Interna skica. Nije odobrena za objavu.</p>}<Documents docs={legalDocs.slice(1)}/><p><a href="/terms">Pravila nagradnog takmičenja</a></p></div>;}
