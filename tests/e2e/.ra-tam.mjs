import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const B='http://127.0.0.1:4173', out='/tmp/ra';
const res=await fetch('http://127.0.0.1:3100/api/dang-nhap',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({tenDangNhap:'tgd.cty.gialap',matKhau:process.env.E2E_MAT_KHAU})});
const {token}=await res.json();
const br=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
const mk=async(vp,extra)=>{const ctx=await br.newContext({viewport:vp,deviceScaleFactor:1});
  await ctx.addInitScript(([t,e])=>{localStorage.setItem('xaylap368.token',t);localStorage.setItem('xaylap368.huong-dan','xong');for(const [k,v] of Object.entries(e)) localStorage.setItem(k,v);},[token,extra]); return ctx;};
// lấy danh sách trang từ menu "Tất cả chức năng"
const c0=await mk({width:1440,height:900},{}); const p0=await c0.newPage(); await p0.goto(B+'/#/hom-nay',{waitUntil:'load'}); await p0.waitForTimeout(5000);
await p0.getByText('Tất cả chức năng').click(); await p0.waitForTimeout(800);
let links=await p0.evaluate(()=>[...new Set([...document.querySelectorAll('.bo-cuc-menu a[href^="#/"], nav a[href^="#/"]')].map(a=>a.getAttribute('href')))]);
links=links.filter(h=>!/dang-xuat/.test(h)); await c0.close();
console.log('so trang',links.length);
const modes=[['may',{width:1440,height:900},{}],['dt-toi',{width:390,height:844},{'xaylap368.giao-dien':'toi'}],['chu-to',{width:1280,height:800},{'xaylap368.chu-to':'1'}]];
const report=[];
for(const [m,vp,extra] of modes){
  const ctx=await mk(vp,extra); const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(String(e).slice(0,160)));
  for(const [i,h] of links.entries()){
    errs.length=0;
    await p.goto(B+'/'+h,{waitUntil:'load'}).catch(()=>{}); await p.waitForTimeout(2600);
    const r=await p.evaluate(()=>{
      const de=document.documentElement; const over=de.scrollWidth-de.clientWidth;
      // chữ bị cắt: phần tử có nội dung tràn khỏi chính nó theo chiều ngang mà không có dấu ...
      const clipped=[...document.querySelectorAll('h1,h2,h3,button,a,label,th,td,strong,.ui-nut')].filter(e=>{const s=getComputedStyle(e);return e.scrollWidth>e.clientWidth+2 && s.overflow!=='visible' && s.textOverflow!=='ellipsis' && e.offsetParent;}).slice(0,4).map(e=>(e.className||e.tagName)+':'+e.textContent.trim().slice(0,30));
      // hình vẽ đầu trang đè lên nút/tiêu đề
      const sk=document.querySelector('.ui-dau-trang > .nv-canh'); let hit=[];
      if(sk && getComputedStyle(sk).display!=='none'){const a=sk.getBoundingClientRect(); hit=[...document.querySelectorAll('.ui-dau-trang h1, .ui-dau-trang-nut, .ui-dau-trang p')].filter(e=>{const b=e.getBoundingClientRect();return !(b.right<=a.left||b.left>=a.right||b.bottom<=a.top||b.top>=a.bottom);}).map(e=>e.tagName+'.'+e.className);}
      const h1=document.querySelector('h1')?.textContent?.trim().slice(0,40);
      return {over,clipped,hit,h1};
    });
    const name=`${m}-${String(i).padStart(2,'0')}`;
    await p.screenshot({path:`${out}/${name}.jpg`,type:'jpeg',quality:55});
    report.push({m,h,name,...r,errs:[...errs]});
  }
  await ctx.close();
}
writeFileSync(`${out}/bao-cao.json`,JSON.stringify(report,null,1));
await br.close();
