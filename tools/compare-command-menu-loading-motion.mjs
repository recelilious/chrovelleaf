// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {phases} from '../reference/command-menu-loading-motion.mjs';

const pin = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url))).s2;
const cases = ['standalone','trigger'].flatMap(host => ['fine','coarse'].flatMap(density =>
  ['normal','reduce'].flatMap(motion => ['initial','append'].map(phase =>
    [host,density,motion,phase].join('-')))));
const angleStep = 5;
const circleDegrees = 360;
const turn = 2*Math.PI;
const pixelsPerAngle = 3;
function cycle(angle) { return (angle % circleDegrees + circleDegrees) % circleDegrees; }
function angularError(a,b) { return Math.abs(cycle(a-b+180)-180); }
function near(a,b,limit,label) {
  assert(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) <= limit, label+': '+a+' vs '+b);
}
function cosine(a) { return Math.cos(a*turn/circleDegrees); }
function sine(a) { return Math.sin(a*turn/circleDegrees); }

function ease(x, x1, y1, x2, y2) {
  const cubic = (t,a,b) => 3*(1-t)**2*t*a + 3*(1-t)*t*t*b + t**3;
  let lo=0, hi=1;
  for (let i=0;i<23;i++) {
    const at = (lo+hi)/2;
    if (cubic(at,x1,x2)<x) lo=at;
    else hi=at;
  }
  return cubic((lo+hi)/2,y1,y2);
}
function waveform(millis) {
  const phase = (millis % 1000)/1000;
  const start = 360*ease(phase,.6,.1,.3,.9);
  const dash = phase < .3 ? ease(phase/.3,.25,.1,.25,1.3) : 1-ease((phase-.3)/.7,.25,.1,.25,1.3);
  const arc = 90 + 198*dash;
  return {start,arc,mid:cycle(start+arc/2)};
}

function paintedArc(PNG, root, id, frame) {
  assert.equal(frame.file,frame.file.split(/[/\\]/).at(-1));
  const image = PNG.sync.read(readFileSync(join(root,id,frame.file)));
  const {x,y,width,height} = frame.crop;
  const center = [x+width/2,y+height/2];
  const radial = width/2-1;
  assert(width >= 12 && width <= 32 && Math.abs(width-height) < 0.25, 'circle size and aspect');
  const sectors = [];
  for (let angle=0;angle<360;angle+=angleStep) {
    let hits=0;
    for (let i=0;i<pixelsPerAngle;i++) {
      const r = radial + (i-1)*0.5;
      const px=Math.floor(center[0]+r*sine(angle));
      const py=Math.floor(center[1]-r*cosine(angle));
      assert(px>=0 && px<image.width && py>=0 && py<image.height);
      const [red,green,blue] = image.data.subarray((py*image.width+px)*4,(py*image.width+px)*4+3);
      hits += Number(blue-red>55 && blue-green>25);
    }
    if (hits>=2) sectors.push(angle);
  }
  assert(sectors.length >= 12 && sectors.length <= 67, id+'/'+frame.file+' paints a visible partial arc');
  const dx=sectors.reduce((n,a)=>n+sine(a),0);
  const dy=sectors.reduce((n,a)=>n+cosine(a),0);
  return {sectors:new Set(sectors), midpoint:cycle(Math.atan2(dx,dy)/turn*360), extent:sectors.length*angleStep};
}

function sourcePhase(frame,label) {
  const m = /^matrix\(([^,]+), ([^,]+),/.exec(frame.rotation);
  assert(m, label+' computed SVG rotation');
  const angle=cycle(Math.atan2(Number(m[2]),Number(m[1]))/turn*360);
  const expected=waveform(frame.time);
  assert(angularError(angle,expected.start)<0.01,label+' pinned rotation ease and period');
  near((100-frame.dash)*3.6,expected.arc,0.01,label+' pinned dash ease and period');
  assert.equal(frame.animations.length,2,label+' both SVG animations');
  assert(frame.animations.every(a=>a.time===frame.time && a.duration===1000 && a.iterations==='Infinity'),
    label+' both animations use the requested controlled phase');
}

function checkPaint(arc,millis,label,angleTolerance,extentTolerance) {
  const expected=waveform(millis);
  const midpointError=angularError(arc.midpoint,expected.mid);
  assert(midpointError<=angleTolerance,
    label+' clockwise phase: measured '+arc.midpoint.toFixed(1)+'°, expected '+expected.mid.toFixed(1)+'°');
  // Rounded stroke ends cover a few extra sectors on a small ring.
  near(arc.extent,expected.arc,extentTolerance,label+' dash extent');
  return {midpointError,extentError:Math.abs(arc.extent-expected.arc)};
}
function compareArcShape(a,b,sectorTolerance,label) {
  const different=[...a.sectors].filter(angle=>!b.sectors.has(angle)).length
    + [...b.sectors].filter(angle=>!a.sectors.has(angle)).length;
  assert(different<=sectorTolerance,label+' painted angular sectors differ by '+different);
  return different;
}
const readJson = file => JSON.parse(readFileSync(file,'utf8'));
const motionKeys=['before','toggled','restored','stationary','stationaryLater','reenabled','reenabledLater','exiting','hidden','reopenedStart','reopened'];
const activity = sample => sample.events.filter(event=>['intent','open','action'].includes(event.type));

export function compareMotion(PNG,web,native,webRoot,nativeRoot,profile) {
  assert.equal(web.browser,'141.0.7390.37');
  assert.equal(web.upstream.commit,pin.commit);
  assert.equal(native.platform,profile==='windows'||profile==='clock'?'windows':'linux');
  assert.equal(native.clock,profile==='clock'?'controlled/software':'winit/software');
  const controlled = profile==='clock';
  assert.deepEqual(Object.keys(web.commandMenuLoadingMotion).sort(),[...cases].sort());
  assert.deepEqual(Object.keys(native.profiles).sort(),[...cases].sort());
  let maxDifferent=0, maxLag=0, pairedFrames=0, maxMidpointError=0, maxExtentError=0;
  for (const id of cases) {
    const browser=web.commandMenuLoadingMotion[id];
    const client=native.profiles[id];
    assert.deepEqual(browser.frames.map(frame=>frame.time),phases);
    assert.deepEqual(client.frames.map(frame=>frame.time),phases);
    assert(new Set(client.frames.map(frame=>frame.elapsed)).size>=9,id+' samples distinct clock positions');
    assert.deepEqual(Object.keys(client.motion).sort(),[...motionKeys].sort());
    const label = browser.density==='coarse'
      ? (browser.phase==='initial'?'Chargement...':'Chargement supplémentaire...')
      : (browser.phase==='initial'?'Loading…':'Loading more…');
    assert.deepEqual(browser.ax,[{name:label,value:null,focusable:false}]);
    for (const [i,reference] of browser.frames.entries()) {
      const actual=client.frames[i];
      const scope=id+'/'+reference.time+'ms';
      const lag=actual.elapsed-actual.time;
      assert(Number.isFinite(lag) && lag>=0 && lag<=(controlled?0:45),scope+' measured live frame bracket');
      assert.equal(reference.reduced,browser.reduced,scope+' initial media setting');
      assert.equal(actual.systemReduced,browser.reduced,scope+' initial native preference');
      assert.equal(actual.name,label,scope+' progress name');
      assert.equal(actual.open,browser.host==='trigger',scope+' intended popup state');
      assert.equal(actual.focus,'menu',scope+' progress leaves keyboard focus on the menu');
      assert.equal(actual.scale,1,scope+' native DPR');
      near(actual.crop.width,reference.crop.width,1,scope+' matched-font diameter');
      assert(activity(actual).every(event=>event.type!=='action'),scope+' no action during progress');
      sourcePhase(reference,scope);
      const expected=paintedArc(PNG,webRoot,id,reference);
      const actualArc=paintedArc(PNG,nativeRoot,id,actual);
      checkPaint(expected,reference.time,'Chromium '+scope,15,28);
      const errors=checkPaint(actualArc,actual.elapsed,'native '+scope,controlled?16:30,controlled?30:55);
      maxMidpointError=Math.max(maxMidpointError,errors.midpointError);
      maxExtentError=Math.max(maxExtentError,errors.extentError);
      const idealTimed = Math.abs(lag) <= 5;
      if (idealTimed) {
        pairedFrames++;
        maxDifferent=Math.max(maxDifferent,compareArcShape(expected,actualArc,controlled?8:11,scope));
      }
      maxLag=Math.max(maxLag,lag);
    }
    const {before,toggled,restored,stationary,stationaryLater,reenabled,reenabledLater,exiting,hidden,reopenedStart,reopened}=client.motion;
    assert.equal(toggled.systemReduced,!browser.reduced,id+' live native preference applied');
    assert.equal(restored.systemReduced,browser.reduced,id+' original native preference restored');
    assert.equal(stationaryLater.systemReduced,!browser.reduced,id+' stationary while native preference changes');
    for (const pair of [[before,toggled],[toggled,restored],[restored,stationary],[stationary,stationaryLater],[stationaryLater,reenabled]]) {
      assert.equal(pair[0].focus,pair[1].focus,id+' motion changes preserve native focus');
      assert.equal(pair[0].active,pair[1].active,id+' motion changes preserve active command');
      assert.deepEqual(activity(pair[0]),activity(pair[1]),id+' motion policy emits no action or paging intent');
    }
    assert.deepEqual(hidden.progress,[],id+' hidden progress is absent');
    if (browser.host==='trigger') {
      assert.equal(hidden.focus,'Actions',id+' closure restores trigger focus');
      assert.equal(exiting.progress.length,browser.reduced?0:1,id+' existing reduced popup transition');
    }
    const ring = sample=>paintedArc(PNG,nativeRoot,id,sample);
    for (const sample of [before,toggled,restored]) {
      checkPaint(ring(sample),sample.elapsed,id+'/'+sample.file+' system policy',controlled?16:30,controlled?30:55);
    }
    const first=readFileSync(join(nativeRoot,id,stationary.file));
    const last=readFileSync(join(nativeRoot,id,stationaryLater.file));
    assert(first.equals(last),id+' explicit stationary pixels across system changes');
    for (const sample of [stationary,stationaryLater,reenabled]) checkPaint(ring(sample),0,id+'/'+sample.file,16,30);
    checkPaint(ring(reenabledLater),reenabledLater.elapsed,id+' explicit false starts a new cycle',controlled?16:30,controlled?30:55);
    if (browser.host==='standalone'||browser.reduced) {
      checkPaint(ring(reopenedStart),reopenedStart.elapsed,id+' reopened first visible phase',controlled?16:30,controlled?30:55);
    } else assert.equal(reopenedStart,null,id+' animated popup entry does not claim a visible zero-phase frame');
    checkPaint(ring(reopened),reopened.elapsed,id+' reopened starts a new cycle',controlled?16:30,controlled?30:55);
    assert(angularError(ring(reenabled).midpoint,ring(reenabledLater).midpoint)>55,id+' resumed clockwise movement');
    assert(reopened.elapsed>=300 && reopened.elapsed<350,id+' reopen phase sample bracket');
    assert.deepEqual(browser.motion.before.animations.map(a=>a.id),browser.motion.restored.animations.map(a=>a.id),
      id+' Chromium retained animation instances');
    assert(!browser.motion.hidden.animations.length && browser.motion.reopened.animations.length===2,
      id+' Chromium restarts after a hidden presentation');
  }
  return {profile,cases:cases.length,pixelFrames:cases.length*phases.length,pairedFrames,maxDifferent,maxLag,
    maxMidpointError:Number(maxMidpointError.toFixed(2)),maxExtentError:Number(maxExtentError.toFixed(2))};
}

function corruptions(PNG,web,native,referenceRoot,nativeRoot,profile) {
  const first=cases[0];
  const casesToReject=[
    ['unmeasured frame', object=>object.profiles[first].frames.splice(3,1)],
    ['wrong cycle duration', object=>object.profiles[first].frames[8].elapsed=700],
    ['host preference leaks actions', object=>object.profiles[first].motion.toggled.events.push({type:'action',value:'alpha'})],
    ['false stationary', object=>object.profiles[first].motion.stationaryLater.file='phase-440.png'],
    ['wrong restart phase', object=>object.profiles[first].motion.reopened.file='phase-100.png'],
  ];
  for(const [name,mutate] of casesToReject) {
    const broken=structuredClone(native);
    mutate(broken);
    assert.throws(()=>compareMotion(PNG,web,broken,referenceRoot,nativeRoot,profile),name);
  }
  return casesToReject.length;
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [profile,dependencies,referenceRoot,nativeRoot]=process.argv.slice(2);
  assert(['clock','windows','wayland','x11'].includes(profile)&&dependencies&&referenceRoot&&nativeRoot,
    'Usage: node tools/compare-command-menu-loading-motion.mjs clock|windows|wayland|x11 reference-dependencies browser-output native-output');
  const load=createRequire(resolve(dependencies,'package.json'));
  const {PNG}=load('pngjs');
  const web=readJson(join(referenceRoot,'observed.json'));
  const native=readJson(join(nativeRoot,'observed-motion.json'));
  const result=compareMotion(PNG,web,native,referenceRoot,nativeRoot,profile);
  console.log(JSON.stringify({...result,rejectedCorruptions:corruptions(PNG,web,native,referenceRoot,nativeRoot,profile)}));
}
