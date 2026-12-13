// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {ClusterRender} = require('../js/cluster_render_client');
const scene = require('../js/scene');
const nodes = Array.from({length:2048}, (_, i) => ({kind:'solid', x:i%64*10, y:Math.floor(i/64)*12,
    w:1+i%10, h:1+i%12, rgb:[i%256,(i*37)%256,(i*131)%256]}));
const opt = {target:'panel', w:643, h:389, x:100, y:60, z:4};

function capture(compact, list, w, h) {
    const client = new ClusterRender('geometry-test');
    client.ready = true; client.solidRects = compact;
    const packets = [];
    client._write = p => packets.push(p);
    const ref = client.mesh(opt);
    client.part(ref,1,{vs:scene.vs, fs:scene.fs});
    assert(client.rectangles(ref,1,w,h,list));
    return {packets, client, ref};
}
function compare(dumper) {
    for (const n of [1,48,128,512,2048]) {
        const list = nodes.slice(0,n);
        const a = capture(true, list, opt.w, opt.h);
        const b = capture(false, list, opt.w, opt.h);
        const small = a.packets.pop(), fallback = b.packets.pop();
        assert.strictEqual(small[4], 82); assert.strictEqual(fallback[4], 77);
        const raw = cp.execFileSync(dumper, [], {input:small});
        const g = scene.compile(list,opt.w,opt.h,1)[0].geometry;
        assert(b.client.geometry(b.ref,1,g));
        assert.deepStrictEqual(fallback,b.packets.pop());
        assert.deepStrictEqual(raw, fallback.slice(22));
        if (n === 512) console.log('512 rectangles, one part: compact wire bytes',small.length,'ordinary mesh bytes',fallback.length);
        assert.strictEqual(b.client.layers.get(b.ref).parts.get(1).rectangles,null);
        assert(!a.client.rectangles(a.ref,1,opt.w,opt.h,[Object.assign({},list[0],{alpha:0.25})]));
        for (const bad of [small.slice(0,16),small.slice(0,small.length-1)]) {
            assert.notStrictEqual(cp.spawnSync(dumper,[],{input:bad}).status,0);
        }
    }
    const overlap = nodes.slice(0,512).map((n,i) => Object.assign({},n,{y:i%2}));
    const client = new ClusterRender('group-test'); client.values = true;
    assert.strictEqual(scene.submitSolids(client,opt,nodes.slice(0,512)).count,4);
    assert.strictEqual(scene.submitSolids(client,opt,overlap).count,1);
}

const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
async function waitFor(check) {
    for (let i = 0; i < 250; ++i) { if (check()) return; await delay(20); }
    throw Error('timeout: ' + check);
}
async function start(binary, socket) {
    const child = cp.spawn(binary,[socket],{stdio:['pipe','pipe','pipe']});
    let diag = ''; child.stderr.on('data',d => { diag = (diag+d).slice(-1000); });
    await new Promise((resolve,reject) => {
        child.once('error',reject); child.once('exit',() => reject(Error(diag))); child.stdout.once('data',resolve);
    });
    child.stdout.resume();
    return () => new Promise(resolve => { child.once('close',resolve); child.stdin.end(); });
}
async function reconnect(newHost, legacyHost) {
    const dir = fs.mkdtempSync(os.tmpdir()+'/rects-'), socket = path.join(dir,'render.sock');
    const c = new ClusterRender('style-client',socket);
    const h = scene.submitSolids(c,opt,nodes.slice(0,512));
    let shown = false, refusal, close;
    const wire=[];
    const write=c._write.bind(c);
    c._write=p=>{ if(c.connected && (p[4]===82 || p[4]===77)) wire.push(p[4]); write(p); };
    c.on('refused',(op,id,why)=>{refusal=[op,id,why].join(' ');});
    c.on('layer',(id,state)=>{if(id===h.ref && state==='shown') shown=true;});
    try {
        for(const [bin,compact] of [[newHost,true],[legacyHost,false],[newHost,true]]) {
            shown=false;wire.length=0;
            close=await start(bin,socket);
            if(c.closed) c.connect();
            await waitFor(()=>shown || refusal);
            assert.strictEqual(refusal,undefined);
            assert.strictEqual(c.solidRects,compact);
            assert.strictEqual(c.implementation,compact ? 'faster-ida' : '');
            assert.deepStrictEqual(wire,[compact?82:77]);
            await close();close=null;
            await waitFor(()=>!c.ready);
        }
        console.log('The retained scene reported shown across current → legacy → current, one geometry upload on every connection.');
    } finally {
        c.close();
        if(close) await close();
        if(fs.existsSync(socket)) fs.unlinkSync(socket);
        fs.rmdirSync(dir);
    }
}
const args=process.argv.slice(2);
compare(args[0]);
if(args[1] && args[2]) reconnect(args[1],args[2]).catch(e=>{console.error(e);process.exitCode=1;});
