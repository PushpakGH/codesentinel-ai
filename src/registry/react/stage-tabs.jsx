import React from 'react';
import * as Tabs from '@radix-ui/react-tabs';

export function StageTabs({ options, value, onChange }) {
  return <Tabs.Root data-cs-kit="stage-tabs" value={value} onValueChange={onChange}
    style={{minWidth:0, maxWidth:'100%'}}>
    <Tabs.List aria-label="Filter by stage" style={{display:'flex',gap:4,flexWrap:'wrap'}}>
      {options.map(label => <Tabs.Trigger key={label} value={label} type="button"
        style={{border:'1px solid transparent',borderRadius:24,padding:'9px 15px',font:'inherit',fontSize:14,
          background:label===value?'var(--ink,#193d35)':'transparent',
          color:label===value?'var(--paper,white)':'inherit',cursor:'pointer'}}>{label}</Tabs.Trigger>)}
    </Tabs.List>
  </Tabs.Root>;
}
