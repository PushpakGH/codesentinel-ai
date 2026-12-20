import React from 'react';
import * as Progress from '@radix-ui/react-progress';

export function StageProgress({ labels, current }) {
  const percent = Math.round((current+1) / labels.length * 100);
  return <div data-cs-kit="stage-progress" style={{minWidth:0}}>
    <Progress.Root aria-label="Workflow progress" value={percent} getValueLabel={()=>labels[current]}
      style={{overflow:'hidden', height:6, background:'#8a998f42',borderRadius:6}}>
      <Progress.Indicator style={{width:percent+'%',height:'100%',background:'var(--accent,#c75227)'}} />
    </Progress.Root>
    <ol style={{listStyle:'none',margin:'10px 0 0',padding:0,display:'flex',gap:6}}>
      {labels.map((label,i)=><li key={label} aria-current={i===current?'step':undefined}
        style={{fontWeight:i===current?700:400,flex:1,fontSize:13,overflowWrap:'anywhere'}}>{label}</li>)}
    </ol>
  </div>;
}
