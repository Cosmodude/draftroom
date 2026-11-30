import { paragraph, plainDoc } from './store.mjs';
export function seed(store) {
  if (store.list().length) return;
  store.create({ title: 'Bench notes · illustrative dataset', kind: 'note', content: plainDoc('DEMO DATA — these are invented values for exploring Draftroom, not research findings.\nA fictional bench study compares drag parallel and perpendicular to a block. At 20 mm depth, parallel drag is 0.42 N and perpendicular drag is 0.71 N.\nOnly one measurement per orientation was collected. There are no repeat trials, error bars, or confidence intervals. A claim of statistical significance is not supported by these notes.') });
  store.create({ title: 'Drag measurements · example.csv', kind: 'result', content: plainDoc('DEMO DATA — illustrative only.\ndepth_mm,parallel_N,perpendicular_N\n10,0.21,0.34\n20,0.42,0.71\n30,0.64,1.06\n40,0.88,1.43') });
  store.create({ title: 'Directional drag in granular media', kind: 'paper', content: { type: 'doc', content: [
    paragraph('EXAMPLE PAPER · ILLUSTRATIVE DATA'),
    {type:'heading',attrs:{level:2},content:[{type:'text',text:'A small experiment. A clearer question.'}]},
    paragraph('How does the direction of movement affect resistance in a granular bed? This example shows how a paper, its working notes, and its evidence can live together.'),
    {type:'heading',attrs:{level:2},content:[{type:'text',text:'Observations'}]},
    paragraph('At a depth of 20 mm, perpendicular drag was 0.71 N and parallel drag was 0.42 N. The resulting anisotropy ratio was approximately 1.69.'),
    {type:'equation',attrs:{latex:'R = \\frac{F_{\\perp}}{F_{\\parallel}} = \\frac{0.71}{0.42} \\approx 1.69'}},
    {type:'chart',attrs:{csv:'Depth (mm),Parallel (N),Perpendicular (N)\n10,0.21,0.34\n20,0.42,0.71\n30,0.64,1.06\n40,0.88,1.43',caption:'Illustrative drag measurements. No repeat trials.'}},
    {type:'heading',attrs:{level:2},content:[{type:'text',text:'What remains uncertain'}]},
    paragraph('These observations suggest a direction-dependent response. Repeat trials are needed to estimate uncertainty before making a stronger claim.'),
    paragraph('Select a passage to leave a comment. Use Import evidence to add your research notes and results, then ask a local agent to review this paper through MCP.')
  ]} });
}
