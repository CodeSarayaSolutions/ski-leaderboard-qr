'use client';
export default function Documents({docs}) {
 return <section className="velo-legal" aria-label="Dokumenti nagradnog takmičenja">
  <h2>Dokumenti nagradnog takmičenja</h2>
  <p className="velo-legal-intro">Pročitajte dokumente prije slanja rezultata.</p>
  {docs.map(d=><details className="velo-legal-panel" id={d.id} key={d.id}>
   <summary>{d.title}</summary>
   <div className="velo-legal-content" role="region" aria-label={d.title} dangerouslySetInnerHTML={{__html:d.html}} />
  </details>)}
 </section>;
}
export function openDocument(e,id) {
 const panel=document.getElementById(id);
 if(!panel)return;
 e.preventDefault();
 panel.open=true;
 panel.querySelector('summary')?.focus({preventScroll:true});
 panel.scrollIntoView({block:'start'});
}
