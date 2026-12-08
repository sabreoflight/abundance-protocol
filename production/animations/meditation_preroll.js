/* The ad that plays before the free meditations (its own file; the meditations are untouched). About 19 s.
   Script: production/social/meditation-preroll.json. v04 (Kennon: stronger; use the stars-in-the-sky metaphor;
   a LARGE gold button, maybe a 50% split): the product's own sky, where every morning lights a star and the
   week draws a constellation.
     "One hour won't change your life"  one star flares, then fades back
     "A daily practice can"             stars light one by one and gold lines join them: a constellation
     "Eight lessons, every meditation"  its eight stars pulse in turn; "a new mission every morning": a dawn glow
     "Just $19 to begin"                the sky fills with a year of small stars
     "Hit Begin now"                    split end card: the sky on top, a solid gold half below that reads
                                        BEGIN · $19 (in the site's player that gold half is the real button)
   Everything pulses on the 112 BPM beat of the soundtrack's "pulse" layer.
   Narration starts (s): 0.2 1.6 5.3 11.9 16.3 (tools/mix_social.sh reads them from the json). */
const T0=.2, BEAT=60/112, ONE=1.75, DAILY=3.68, MORNING=9.37, PRICE=11.9, CARD=16.2;
// v07, the value stack: each star of the constellation is something they get, labelled as the narrator lists it
// ("Eight lessons, every meditation, a new mission every morning, and so much more").
// v07b: the labels sat on the stars and were too small to read, so the sky steps left and the list builds on the
// right, big; each item's gold star pops as its star in the constellation pulses.
const LABELS=['8 lessons, yours for life','Worksheets for every lesson','Every meditation, uninterrupted','New members-only meditations','A new mission every morning','Your private journal','Your own night sky','Narrated lessons, as released'];
const GOLDLBL=3;   // the members-only line is the one in gold
const LBL=(i)=>7.13+i*.58;
const _c=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)), _eo=x=>1-Math.pow(1-_c(x),3), _eio=x=>{x=_c(x);return x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2};
const kick=gt=>gt<T0?0:Math.exp(-(((gt-T0)%BEAT))/.13);
const pop=(gt,t)=>gt<t?0:_eo((gt-t)/.25)*(1+.35*Math.exp(-(gt-t)/.18)*Math.sin((gt-t)*30));
const C=[[-560,110],[-400,-40],[-230,-150],[-50,-70],[110,-200],[290,-120],[430,40],[590,-60]];  // the constellation
const LIT=(i)=>DAILY+i*.27;                                                                     // when each star lights
let _seed=77; const _r=()=>{_seed=(_seed*1664525+1013904223)>>>0;return _seed/4294967296};   // own generator: social_common.js loads after this
const SKY=Array.from({length:320},()=>({x:(_r()-.5)*1860,y:-395+_r()*690,s:.7+_r()*1.5,t:PRICE+.1+_r()*2.4,ph:_r()*Math.PI*2}));
const INK=[26,20,5];
function splitCard(gt){
    const e=_eo((gt-CARD)/.4); if(e<=0)return;
    const k=kick(gt), half=H/2, top=H-half*e;
    ctx.fillStyle=rgba(mix(GOLD,[255,228,160],.4*k),1); ctx.fillRect(0,top,W,H-top);
    ctx.fillStyle=rgba([255,246,220],.95); ctx.fillRect(0,top,W,4);
    const a=_eo((gt-CARD-.15)/.35);
    ctx.save(); ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.font=`700 ${FMT==='h'?92:96}px Tinos`; ctx.shadowColor=rgba(GOLD,.9); ctx.shadowBlur=14+12*k; ctx.fillStyle=rgba(GOLD,a);
    ctx.fillText('Hit Begin now.',W/2,half-(FMT==='h'?78:150)); ctx.shadowBlur=0;
    const by=top+half*.46, s=1+.035*k;
    ctx.translate(W/2,by); ctx.scale(s,s);
    ctx.font=`800 ${FMT==='h'?168:150}px Inter`; ctx.fillStyle=rgba(INK,a); ctx.fillText('BEGIN · $19 →',0,0);
    ctx.setTransform(1,0,0,1,0,0);
    ctx.font=`600 ${FMT==='h'?42:46}px Inter`; ctx.fillStyle=rgba(INK,.72*a); ctx.fillText('missionabundance.ca',W/2,top+half*.8);
    ctx.restore();
}
// The value stack, in screen pixels (1920x1080): header, eight items, "…and so much more", and a footnote under the sky.
function stackCard(gt){
  const out=1-_eo((gt-PRICE+.25)/.3); if(gt<5.3||out<=0)return;
  const WHITE=[236,240,255], X=1010, k=kick(gt);
  ctx.save(); ctx.textBaseline='middle'; ctx.textAlign='left';
  const h=_eo((gt-5.4)/.45)*out;
  ctx.globalAlpha=h; ctx.font='700 66px Tinos'; ctx.fillStyle=rgba(WHITE,1);
  ctx.fillText('The ',X,180+(1-h)*10); const tw=ctx.measureText('The ').width;
  ctx.shadowColor=rgba(GOLD,.8); ctx.shadowBlur=12; ctx.fillStyle=rgba(GOLD,1); ctx.fillText('Abundance Protocol',X+tw,180+(1-h)*10); ctx.shadowBlur=0;
  ctx.fillStyle=rgba(GOLD,.55); ctx.fillRect(X,226,150*h,3);
  LABELS.forEach((t,i)=>{
    const p=pop(gt,LBL(i)); if(p<=0)return;
    const y=292+i*68, a=_c(p)*out, pulse=gt>LBL(i)?Math.exp(-(gt-LBL(i))/.35):0;
    ctx.globalAlpha=1;
    orb(X+20,y,34+22*pulse,GOLD,(.22+.25*pulse)*a);
    star4(X+20,y,(15+9*pulse)*_c(p)*(1+.08*k),GOLD,.95*a,gt*.3+i);
    ctx.globalAlpha=a; ctx.font=`${i===GOLDLBL?600:500} 44px Inter`;
    ctx.fillStyle=i===GOLDLBL?rgba(GOLD,1):rgba(WHITE,.96); ctx.fillText(t,X+60+(1-_c(p))*18,y);
  });
  const m=_eo((gt-11.2)/.35)*out;
  if(m>0){ctx.globalAlpha=m; ctx.font='italic 700 54px Tinos'; ctx.fillStyle=rgba(WHITE,1); ctx.fillText('…and so much ',X,858);
    const mw=ctx.measureText('…and so much ').width; ctx.shadowColor=rgba(GOLD,.9); ctx.shadowBlur=14; ctx.fillStyle=rgba(GOLD,1); ctx.fillText('more.',X+mw,858); ctx.shadowBlur=0;}
  const f=_eo((gt-9.1)/.5)*out;
  if(f>0){ctx.globalAlpha=.78*f; ctx.textAlign='center'; ctx.font='500 27px Inter'; ctx.fillStyle=rgba(WHITE,1);
    ctx.fillText('New members-only meditations and narrated',500,880); ctx.fillText('lessons are added as they’re released.',500,918);}
  ctx.restore(); ctx.globalAlpha=1;
}
// B: the pill button. Its box (1920x1080): x 410-1510, y 595-805; public/site.css .pre-cta.card.pill matches it.
function pillCard(gt){
  const e=_eo((gt-CARD)/.4); if(e<=0)return;
  const k=kick(gt), a=_eo((gt-CARD-.1)/.35);
  ctx.save(); ctx.textAlign='center'; ctx.textBaseline='middle';
  ctx.font='700 92px Tinos'; ctx.shadowColor=rgba(GOLD,.9); ctx.shadowBlur=14+12*k; ctx.fillStyle=rgba(GOLD,a);
  ctx.fillText('Hit Begin now.',W/2,470); ctx.shadowBlur=0;
  const cx=W/2, cy=700, w=1100, h=210, s=(.9+.1*e)*(1+.03*k);
  ctx.translate(cx,cy); ctx.scale(s,s); ctx.globalAlpha=e;
  ctx.shadowColor=rgba(GOLD,.85); ctx.shadowBlur=40+30*k;
  ctx.fillStyle=rgba(mix(GOLD,[255,228,160],.35*k),1); ctx.beginPath(); ctx.roundRect(-w/2,-h/2,w,h,h/2); ctx.fill(); ctx.shadowBlur=0;
  ctx.strokeStyle=rgba([255,246,220],.9); ctx.lineWidth=4; ctx.stroke();
  ctx.font='800 124px Inter'; ctx.fillStyle=rgba(INK,a); ctx.fillText('BEGIN · $19 →',0,6);
  ctx.setTransform(1,0,0,1,0,0); ctx.globalAlpha=1;
  ctx.font='600 42px Inter'; ctx.fillStyle=rgba([232,238,255],.8*a); ctx.fillText('missionabundance.ca',W/2,905);
  ctx.restore();
}
window.VIDEO={
  dur:19.15, endAt:99,
  bg:[[0,'#070b1c','#0e1533'],[PRICE,'#0a1028','#141e46'],[19.15,'#0b1230','#16204a']],
  scenes:[
    {start:0,   dur:1.55,fade:.35,lines:[['Let\'s be *honest*.','Let\'s be *honest*.',1,.1,null,'h',{fade:.5}]]},
    {start:1.55,dur:3.7,fade:.35,lines:[['One hour won\'t\n*change your life*.','One hour won\'t *change your life*.',1,.1,null,'h',{fade:.5}],['A *daily practice* can.','A *daily practice* can.',2,2.15,null,'h',{fade:.5}]]},
    {start:5.25,dur:6.6,fade:.35,lines:[]},   // the value stack is drawn by stackCard() in the overlay
    {start:11.85,dur:4.35,fade:.35,lines:[['Just *$19*\nto begin.','Just *$19* to begin.',1,.1,null,'h',{fade:.4,size:{v:110,h:96}}],['lessons yours for life','lessons yours for life',2,2.35,null,'s',{fade:.5}]]},
    {start:CARD,dur:2.95,fade:.3,lines:[]},
  ],
  visual(gt){
    const k=kick(gt), card=_eo((gt-CARD)/.45), price=_eo((gt-PRICE)/.6), morn=_eo((gt-MORNING)/1.6);
    const side=_eio((gt-5.35)/.6)*(1-_eio((gt-PRICE+.3)/.6));               // the value stack: the sky steps left for the list
    ctx.translate(-455*side,95*side); const ss=1-.3*side; ctx.scale(ss,ss);
    ctx.translate(0,-120*card); const sh=1-.38*card; ctx.scale(sh,sh);      // the sky lifts into the top half at the end
    // dawn: a new mission every morning
    orb(0,lerp(380,190,morn),520,WARM,.2*morn); orb(0,lerp(380,190,morn),240,GOLD,.14*morn);
    // a year of mornings: small stars pop all over the sky once the price lands
    for(const s of SKY){const p=pop(gt,s.t);if(p<=0)continue;dot(s.x,s.y,s.s*_c(p)*(1+.25*k),[255,240,205],(.45+.3*Math.sin(gt*2.2+s.ph))*_c(p))}
    // the lines of the constellation, drawn as each next star lights
    for(let i=0;i<C.length-1;i++){
      const lp=_eio((gt-LIT(i+1)+.05)/.3); if(lp<=0)continue;
      const [x0,y0]=C[i],[x1,y1]=C[i+1];
      ctx.save(); ctx.strokeStyle=rgba(GOLD,(.5+.25*k+.15*price)); ctx.lineWidth=2.2+1.4*price; ctx.shadowColor=rgba(GOLD,.8); ctx.shadowBlur=8+10*price;
      ctx.beginPath(); ctx.moveTo(x0,y0); ctx.lineTo(lerp(x0,x1,lp),lerp(y0,y1,lp)); ctx.stroke(); ctx.restore();
    }
    // the stars
    C.forEach(([x,y],i)=>{
      const lit=pop(gt,LIT(i)), faint=i===3?_eo(gt/1.2)*.45:0;
      const flare=i===3&&gt<DAILY+1?_eo((gt-ONE)/.35)*(1-_eo((gt-ONE-.9)/1.1)):0;   // one hour: a flare that fades
      const pulse=gt>LBL(i)?Math.exp(-(gt-LBL(i))/.35):0;                                 // its label arrives
      const a=Math.max(faint,_c(lit));
      if(flare>0){orb(x,y,210*flare,GOLD,.5*flare);star4(x,y,70*flare,[255,240,205],.8*flare,gt*.4)}
      if(a<=0)return;
      orb(x,y,(46+14*k+40*pulse)*(1+.3*price),GOLD,(.32+.2*pulse)*a);
      dot(x,y,(6+2.5*k+4*pulse)*(1+.2*price),[255,246,220],.95*a);
      if(lit>0)star4(x,y,(20+10*pulse+8*price)*_c(lit),GOLD,.75*_c(lit),gt*.3+i);
      if(pulse>0)ring(x,y,30+60*(1-pulse),GOLD,.6*pulse,2);
    });
    // the price: a burst across the constellation
    if(gt>PRICE){const b=(gt-PRICE)/1.1;if(b<1)ring(0,-60,80+b*760,[255,244,210],.55*(1-b),3)}
  },
  // The end card, above everything. A (ENDCARD 'split'): sky on top, a solid gold half below that is the button.
  // B (ENDCARD 'pill'): the sky stays whole, with one large glowing gold button in the middle.
  overlay(gt){ stackCard(gt); (window.ENDCARD==='pill'?pillCard:splitCard)(gt); },
};
