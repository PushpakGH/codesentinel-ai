import React, { useId } from 'react';

// A responsive woodcut landscape. Different records shift the sun and mountain ridges.
export function FieldPanorama({ title, caption }) {
  const clip = useId();
  const seed = Array.from(String(title)).reduce((n,c)=>(n*31+c.charCodeAt(0))%997,0);
  const x = 440 + seed%166;
  const ridge = 270 + seed%128;
  return <figure data-cs-kit="field-panorama" style={{margin:0,containerType:'inline-size',background:'#ebdfbd',color:'#fffae5',overflow:'hidden',borderRadius:12}}>
    <svg viewBox="0 0 760 320" preserveAspectRatio="xMidYMid slice" aria-label={'Landscape for '+title}
      role="img" style={{display:'block',width:'100%',height:'clamp(165px,34cqw,390px)'}}>
      <defs><clipPath id={clip}><circle cx={x} cy="116" r="74"/></clipPath></defs>
      <circle cx={x} cy="116" r="74" fill="#ec6436"/>
      <g clipPath={'url(#'+clip+')'} stroke="#ebdfbd">
        {Array.from({length:20},(_,i)=><path key={i} d={'M0 '+(108+i*4)+'h760'} strokeWidth={i/6}/>)}
      </g>
      <path d={'M0 160L104 85L175 129L'+ridge+' 63L478 162L620 107L760 154V320H0Z'} fill="#bcad83"/>
      <path d={'M0 194L158 140L'+ridge+' 63L290 129L313 121L249 185L440 189L620 107L530 168L760 154V320H0Z'} fill="#86967c"/>
      <path d="M0 138Q84 155 188 196T400 206Q548 188 760 115V320H0Z" fill="#43716a"/>
      <path d="M0 208Q200 235 460 205T760 203V320H0Z" fill="#99b7a2"/>
      {Array.from({length:50},(_,i)=><path key={i} d={'M'+(i*73%730)+' '+(218+i*17%78)+'h'+(5+i%17*3)} stroke="#f8ead0" strokeWidth="1.3"/>)}
      <path d="M0 180Q119 195 264 258L423 283L760 240V320H0Z" fill="#153f3b"/>
      {Array.from({length:72},(_,i)=>{
        const a=i*47%760, b=a<290?194+a*.27:320-a*.09;
        const h=14+(i*23+seed)%47;
        return <path key={i} transform={'translate('+a+' '+b+') scale('+h/40+')'} d="M0 -40L-6 -19H-3L-10 -8H-6L-13 4H13L6 -8H10L3 -19H6Z" fill="#153f3b"/>;
      })}
      <path d="M190 73q9 -1 14 5q3 -9 16 -12M233 56q6 0 10 4q3 -6 12 -7M268 71q5 0 8 4q4 -6 11 -7" fill="none" stroke="#24403a" strokeWidth="2"/>
    </svg>
    <figcaption style={{padding:'12px 18px',background:'#153f3b',
      display:'flex',justifyContent:'space-between',gap:12,alignItems:'center',overflowWrap:'anywhere'}}>
      <strong>{title}</strong><span style={{fontSize:12}}>{caption}</span>
    </figcaption>
  </figure>;
}
