#!/usr/bin/env bash
# Smoke test on an emulator: the title (the next building on its lot), job 1 planned and
# fired with the tidy plan, the collapse, the results, the upgrades, back to the title.
PKG=com.anuragstpl.demolition
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
connect
js "(async()=>{ for(let i=0;i<40 && !document.querySelector('#demo');i++) await new Promise(r=>setTimeout(r,500)); await new Promise(r=>setTimeout(r,8000)); return 1 })()"
shot 01-title
js "JSON.stringify({banner: getComputedStyle(document.documentElement).getPropertyValue('--banner'), top: getComputedStyle(document.documentElement).getPropertyValue('--top'), text: __g.text().slice(0,60), gl: !!document.createElement('canvas').getContext('webgl2'), wasm: typeof WebAssembly})"
js "(async()=>{ window.__autoRun = __g.auto(1, false).then(t => (window.__autoDone = t)); for(let i=0;i<60 && !(window.__job && window.__job.yard && window.__job.yard.phase==='blast');i++) await new Promise(r=>setTimeout(r,500)); await new Promise(r=>setTimeout(r,2500)); return 'firing ' + (window.__job ? window.__job.yard.phase : 'none') })()"
shot 02-collapse
js "(async()=>{for(let i=0;i<120&&!document.querySelector('#btn-next');i++) await new Promise(r=>setTimeout(r,1000)); await new Promise(r=>setTimeout(r,3000)); return __g.text().slice(-200)})()"
shot 03-result
js "(async()=>{__g.go.upgrades(); await new Promise(r=>setTimeout(r,1500)); return __g.text().slice(0,200)})()"
shot 04-upgrades
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,4000)); return __g.core('state',{})})()"
shot 05-title
finish
