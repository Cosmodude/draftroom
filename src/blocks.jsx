import React from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper } from '@tiptap/react';
import katex from 'katex';
import { parseChart } from './chart';
import 'katex/dist/katex.min.css';
function EquationView({node, updateAttributes}) {
  const html = katex.renderToString(node.attrs.latex || '', { displayMode:true,throwOnError:false,trust:false,strict:'warn',maxExpand:1000,maxSize:20 });
  return <NodeViewWrapper className="equation-block"><div contentEditable={false} dangerouslySetInnerHTML={{__html:html}}/><details contentEditable={false}><summary>Edit equation</summary><textarea aria-label="LaTeX equation" value={node.attrs.latex} onChange={e=>updateAttributes({latex:e.target.value})}/></details></NodeViewWrapper>;
}
export const Equation = Node.create({name:'equation',group:'block',atom:true,addAttributes(){return {latex:{default:'E = mc^2'}};},parseHTML(){return [{tag:'div[data-equation]'}];},renderHTML({HTMLAttributes}){return ['div',mergeAttributes(HTMLAttributes,{'data-equation':''})];},addNodeView(){return ReactNodeViewRenderer(EquationView);}});
const colors=['#a47a22','#426f82','#8a698b','#647d48','#aa6255','#6876b0'];
export function Plot({csv,caption}) {
  let data; try { data=parseChart(csv); } catch(e) { return <p className="block-error">{e.message}</p>; }
  const {labels,rows}=data, xs=rows.map(r=>r[0]), ys=rows.flatMap(r=>r.slice(1));
  const xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(0,...ys),ymax=Math.max(0,...ys);
  const x=v=>52+(v-xmin)/(xmax-xmin||1)*510, y=v=>220-(v-ymin)/(ymax-ymin||1)*180;
  return <figure><svg viewBox="0 0 600 280" role="img" aria-label={caption || 'CSV line plot'}>
    {[0,1,2,3,4].map(i=>{const v=ymin+(ymax-ymin)*i/4;return <g key={i}><line x1="52" x2="562" y1={y(v)} y2={y(v)} stroke="#e8e6df"/><text x="42" y={y(v)+4} textAnchor="end">{Number(v.toPrecision(3))}</text></g>;})}
    {labels.slice(1).map((label,i)=><polyline key={label+i} fill="none" stroke={colors[i]} strokeWidth="2.5" points={rows.map(r=>`${x(r[0])},${y(r[i+1])}`).join(' ')}/>)}
    {[xmin,(xmin+xmax)/2,xmax].map((v,i)=><text key={i} x={x(v)} y="243" textAnchor="middle">{Number(v.toPrecision(4))}</text>)}
    <text x="307" y="272" textAnchor="middle">{labels[0]}</text>
  </svg><div className="legend">{labels.slice(1).map((l,i)=><span key={i}><i style={{background:colors[i]}}/>{l}</span>)}</div><figcaption>{caption}</figcaption></figure>;
}
function ChartView({node,updateAttributes}) {
  return <NodeViewWrapper className="chart-block"><div contentEditable={false}><Plot {...node.attrs}/><details><summary>Edit figure</summary><input aria-label="Figure caption" value={node.attrs.caption} onChange={e=>updateAttributes({caption:e.target.value})}/><textarea aria-label="Chart CSV" value={node.attrs.csv} onChange={e=>updateAttributes({csv:e.target.value})}/></details></div></NodeViewWrapper>;
}
export const Chart = Node.create({name:'chart',group:'block',atom:true,addAttributes(){return {csv:{default:'x,y\n0,0\n1,1'},caption:{default:''}};},parseHTML(){return [{tag:'div[data-chart]'}];},renderHTML({HTMLAttributes}){return ['div',mergeAttributes(HTMLAttributes,{'data-chart':''})];},addNodeView(){return ReactNodeViewRenderer(ChartView);}});
