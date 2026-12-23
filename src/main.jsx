import React,{useEffect,useMemo,useState} from 'react';
import{createRoot}from'react-dom/client';
import{supabase,configured}from'./supabase';
import{QRCodeSVG,QRCodeCanvas}from'qrcode.react';
import{Html5Qrcode}from'html5-qrcode';
import*as XLSX from'xlsx';
import{ShoppingCart,Package,Boxes,ClipboardList,Settings,LogOut,Search,Plus,Minus,Trash2,QrCode,Upload,Download,Camera,RefreshCw,User,Shield,Menu,X}from'lucide-react';
import'./style.css';
const money=n=>new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:0}).format(Number(n||0));
const orderCode=()=>`DH${String(Math.floor(Math.random()*10000)).padStart(4,'0')}`;
const PRODUCT_CATEGORIES=['ÁO','KHĂN','SÁCH','TÂN ƯỚC','CẤP HIỆU'];

function safeFileName(value){
 return String(value||'san-pham').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').replace(/[^a-zA-Z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,90)||'san-pham';
}
async function qrPngBlob(value,size=640){
 const mount=document.createElement('div');
 mount.style.cssText='position:fixed;left:-10000px;top:0;width:1px;height:1px;overflow:hidden';
 document.body.appendChild(mount);
 const root=createRoot(mount);
 try{
  root.render(<QRCodeCanvas value={String(value)} size={size} level="H" includeMargin={true}/>);
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const canvas=mount.querySelector('canvas');
  if(!canvas) throw new Error('Không tạo được QR canvas.');
  const blob=await new Promise((resolve,reject)=>{
   try{canvas.toBlob(result=>result?resolve(result):reject(new Error('Trình duyệt không xuất được PNG.')),'image/png')}
   catch(err){reject(new Error(err?.message||'Lỗi chuyển QR thành PNG.'))}
  });
  return blob;
 }finally{
  root.unmount();
  mount.remove();
 }
}

function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0)}return(c^0xffffffff)>>>0}
async function makeZip(files){
 const enc=new TextEncoder(),locals=[],centrals=[];let offset=0;
 for(const f of files){const name=enc.encode(f.name),data=new Uint8Array(await f.blob.arrayBuffer()),crc=crc32(data);
  const lh=new Uint8Array(30+name.length),lv=new DataView(lh.buffer);lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0,true);lv.setUint16(8,0,true);lv.setUint32(14,crc,true);lv.setUint32(18,data.length,true);lv.setUint32(22,data.length,true);lv.setUint16(26,name.length,true);lh.set(name,30);locals.push(lh,data);
  const ch=new Uint8Array(46+name.length),cv=new DataView(ch.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0,true);cv.setUint16(10,0,true);cv.setUint32(16,crc,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,name.length,true);cv.setUint32(42,offset,true);ch.set(name,46);centrals.push(ch);offset+=lh.length+data.length;
 }
 const centralSize=centrals.reduce((n,x)=>n+x.length,0),end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,files.length,true);ev.setUint16(10,files.length,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);return new Blob([...locals,...centrals,end],{type:'application/zip'});
}
function App(){
 const [session,setSession]=useState(null),[profile,setProfile]=useState(null),[loading,setLoading]=useState(true),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[authError,setAuthError]=useState(''),[guest,setGuest]=useState(false);
 const [page,setPage]=useState('pos'),[activeCategory,setActiveCategory]=useState('ÁO'),[products,setProducts]=useState([]),[orders,setOrders]=useState([]),[settings,setSettings]=useState({low_stock_threshold:5,momo_qr_url:''});
 const [cart,setCart]=useState({}),[query,setQuery]=useState(''),[seller,setSeller]=useState(''),[orderNote,setOrderNote]=useState(''),[isPreorder,setIsPreorder]=useState(false),[preorderPaymentMethod,setPreorderPaymentMethod]=useState('Thanh toán khi nhận hàng'),[modal,setModal]=useState(null),[toast,setToast]=useState(''),[busy,setBusy]=useState(false),[mobileNav,setMobileNav]=useState(false);
 const [form,setForm]=useState({sku:'',name:'',description:'',category:'ÁO',variant:'',price:'',stock:''}),[editing,setEditing]=useState(false),[scan,setScan]=useState(false),[newUser,setNewUser]=useState({email:'',name:'',password:'',role:'staff'});
 const admin=profile?.role==='admin';
 const notify=m=>{setToast(m);setTimeout(()=>setToast(''),3000)};
 useEffect(()=>{supabase.auth.getSession().then(({data})=>{setSession(data.session);if(!data.session)setLoading(false)});const{data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>setSession(s));return()=>subscription.unsubscribe()},[]);
 useEffect(()=>{if(!session){setProfile(null);if(guest){setLoading(true);loadAll(true).finally(()=>setLoading(false));}else setLoading(false);return} (async()=>{setLoading(true);const{data,error}=await supabase.from('profiles').select('*').eq('id',session.user.id).single();if(error)notify('Không tải được hồ sơ: '+error.message);setProfile(data);setSeller(data?.full_name||session.user.email||'');await loadAll(false);setLoading(false)})()},[session,guest]);
 async function loadAll(publicOnly=false){const tasks=[supabase.from('products').select('*').order('name'),supabase.from('app_settings').select('*').eq('id',1).single()];tasks.push(supabase.from('orders').select('*,order_items(*)').order('created_at',{ascending:false}).limit(500));const r=await Promise.all(tasks),p=r[0],st=r[1],o=r[2];if(p.error)notify(p.error.message);else setProducts(p.data||[]);if(o){if(o.error)notify(o.error.message);else setOrders(o.data||[])}if(st.data)setSettings(st.data)}
 useEffect(()=>{if(!session&&!guest)return;let channel=supabase.channel('mini-pos-live').on('postgres_changes',{event:'*',schema:'public',table:'products'},()=>loadAll(!session));if(session)channel=channel.on('postgres_changes',{event:'*',schema:'public',table:'orders'},()=>loadAll(false));channel.subscribe();return()=>{supabase.removeChannel(channel)}},[session,guest]);
 const filtered=useMemo(()=>{let q=query.trim().toLowerCase();return products.filter(p=>!q||[p.sku,p.name,p.variant].some(v=>String(v||'').toLowerCase().includes(q)))},[products,query]);
 const visibleProducts=query.trim()?filtered:filtered.filter(p=>(p.category||'ÁO')===activeCategory);
 const cartItems=Object.entries(cart).map(([sku,qty])=>({product:products.find(p=>p.sku===sku),qty})).filter(x=>x.product);
 const total=cartItems.reduce((s,x)=>s+Number(x.product.price)*x.qty,0);
 async function signIn(e){e.preventDefault();setAuthError('');const{error}=await supabase.auth.signInWithPassword({email,password});if(error)setAuthError(error.message)}
 async function signOut(){await supabase.auth.signOut();setCart({})}
 function add(p){setCart(c=>({...c,[p.sku]:isPreorder?(c[p.sku]||0)+1:Math.min((c[p.sku]||0)+1,p.stock)}));setQuery('')}
 function qty(sku,d){setCart(c=>{let n=(c[sku]||0)+d;if(n<=0){let z={...c};delete z[sku];return z}let p=products.find(x=>x.sku===sku);return{...c,[sku]:isPreorder?n:Math.min(n,p?.stock||0)}})}
 async function checkout(method){
  if(!seller.trim()){notify('Vui lòng nhập tên nhân viên bán hàng');return}
  if(!cartItems.length)return;
  const code=orderCode();
  const selectedMethod=isPreorder?method:method;
  if(selectedMethod==='Chuyển khoản MoMo'){
   setModal({type:'payment',code,method:selectedMethod,preorder:isPreorder});
   return;
  }
  await finishOrder(code,selectedMethod,isPreorder)
 }

 async function finishOrder(code,method,preorder=false){
  setBusy(true);
  const items=cartItems.map(x=>({sku:x.product.sku,quantity:x.qty}));
  const{error}=await supabase.rpc('create_pos_order_v2',{p_order_code:code,p_seller_name:seller,p_payment_method:method,p_items:items,p_note:orderNote.trim(),p_preorder:preorder});
  setBusy(false);
  if(error){notify('Không thể tạo đơn: '+error.message);return}
  setCart({});setOrderNote('');setIsPreorder(false);setModal(null);await loadAll(!session);
  notify(preorder?'Đã tạo đơn đặt trước '+code:'Đã hoàn tất đơn '+code)
 }
 function preorderCanComplete(o){
  const items=o.order_items||[];
  if(!items.length)return false;
  return items.every(item=>{
   const current=products.find(p=>p.sku===item.sku);
   return !!current && Number(current.stock||0)>=Number(item.quantity||0);
  });
 }
 async function completePreorder(o){
  if(!preorderCanComplete(o)){notify('Chưa đủ tồn kho cho một hoặc nhiều sản phẩm');return}
  if(o.payment_method==='Thanh toán khi nhận hàng'){
   setModal({type:'preorder-payment',order:o});
   return;
  }
  if(!confirm('Xác nhận hoàn thành đơn '+o.order_code+'? Hệ thống sẽ kiểm tra và trừ tồn kho hiện tại cho toàn bộ sản phẩm trong đơn.'))return;
  setBusy(true);
  const{error}=await supabase.rpc('complete_preorder_order',{p_order_id:o.id});
  setBusy(false);
  if(error){notify('Chưa thể hoàn thành đơn: '+error.message);return}
  await loadAll(!session);notify('Đã hoàn thành đơn '+o.order_code+' và trừ tồn kho')
 }
 async function confirmPreorderPayment(o,method){
  setBusy(true);
  const{error}=await supabase.rpc('complete_preorder_order_with_payment',{p_order_id:o.id,p_payment_method:method});
  setBusy(false);
  if(error){notify('Chưa thể hoàn thành đơn: '+error.message);return}
  setModal(null);await loadAll(!session);notify('Đã hoàn thành đơn '+o.order_code+' và ghi nhận '+method)
 }
 async function choosePreorderPayment(o,method){
  if(method==='Chuyển khoản MoMo'){
   setModal({type:'payment',preorderOrder:o,method:'Chuyển khoản MoMo',code:o.order_code});
   return;
  }
  await confirmPreorderPayment(o,method)
 }

 async function saveProduct(e){e.preventDefault();const payload={sku:form.sku.trim(),name:form.name.trim(),description:(form.description||'').trim(),category:form.category||'ÁO',variant:form.variant,price:Number(form.price),stock:Number(form.stock)};let r=editing?await supabase.from('products').update(payload).eq('sku',form.sku):await supabase.from('products').insert(payload);if(r.error){notify(r.error.message);return}setModal(null);await loadAll();notify('Đã lưu sản phẩm')}
 async function removeOrder(o){if(!admin)return;if(!confirm(`Bạn chắc chắn muốn xóa đơn ${o.order_code}? Thao tác này không thể hoàn tác và số lượng sản phẩm sẽ được hoàn lại kho.`))return;setBusy(true);const{error}=await supabase.rpc('admin_delete_pos_order',{p_order_id:o.id});setBusy(false);if(error){notify('Không thể xóa đơn: '+error.message);return}await loadAll();notify(`Đã xóa đơn ${o.order_code} và hoàn lại tồn kho`)}
 async function removeProduct(p){if(!confirm(`Xóa sản phẩm ${p.sku} – ${p.name}?`))return;const{error}=await supabase.from('products').delete().eq('sku',p.sku);if(error)notify(error.message);else{await loadAll();notify('Đã xóa sản phẩm')}}
 async function importFile(file){
  try{
    const data=await file.arrayBuffer();
    const wb=XLSX.read(data,{type:'array',cellDates:false});
    const sheet=wb.Sheets[wb.SheetNames[0]];
    const rows=XLSX.utils.sheet_to_json(sheet,{defval:'',raw:false});
    if(!rows.length){notify('File không có dữ liệu hoặc thiếu dòng tiêu đề.');return}
    const normalizeKey=k=>String(k).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'d').replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
    const asNumber=v=>{if(typeof v==='number')return v;const t=String(v??'').trim().replace(/\s/g,'').replace(/\.(?=\d{3}(?:\D|$))/g,'').replace(',','.');const n=Number(t);return Number.isFinite(n)?n:NaN};
    let ok=0,skipped=0,failed=[];
    for(let i=0;i<rows.length;i++){
      const norm={};Object.entries(rows[i]).forEach(([k,v])=>norm[normalizeKey(k)]=v);
      const sku=norm.sku||norm.ma_sku||norm.ma_san_pham;
      const name=norm.ten_san_pham||norm.name||norm.product_name;
      if(!String(sku??'').trim()||!String(name??'').trim()){skipped++;continue}
      const price=asNumber(norm.gia_ban??norm.price??0),stock=asNumber(norm.ton_kho??norm.stock??0);
      if(!Number.isFinite(price)||!Number.isFinite(stock)||price<0||stock<0){failed.push(`Dòng ${i+2}: giá hoặc tồn kho không hợp lệ`);continue}
      const payload={sku:String(sku).trim(),name:String(name).trim(),description:String(norm.mo_ta??norm.description??''),category:String(norm.phan_loai??norm.danh_muc??norm.category??norm.group??'ÁO').trim().toUpperCase(),variant:String(norm.size??norm.size_phan_loai??norm.variant??''),price,stock};
      const{error}=await supabase.from('products').upsert(payload,{onConflict:'sku'});
      if(error)failed.push(`Dòng ${i+2} (${payload.sku}): ${error.message}`);else ok++;
    }
    await loadAll();
    const details=failed.length?`; lỗi ${failed.length} dòng: ${failed.slice(0,2).join(' | ')}`:'';
    notify(`Đã nhập/cập nhật ${ok} sản phẩm; bỏ qua ${skipped} dòng${details}`);
  }catch(err){notify('Không đọc được file: '+(err?.message||String(err)))}
}
 function exportCsv(){const rows=[['SKU','Tên sản phẩm','Mô tả','Phân loại','Size','Giá bán','Tồn kho'],...products.map(p=>[p.sku,p.name,p.description||'',p.category||'ÁO',p.variant,p.price,p.stock])];const csv='\ufeff'+rows.map(r=>r.map(v=>`"${String(v??'').replaceAll('"','""')}"`).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='mini-pos-inventory.csv';a.click();URL.revokeObjectURL(a.href)}
 function downloadImportTemplate(){const rows=[['SKU','Tên sản phẩm','Mô tả','Phân loại','Size','Giá bán','Tồn kho'],['AO001','Áo thiếu nhi - Size 1','Áo thun cotton, cổ tròn','ÁO','Size 1',70000,10]];const ws=XLSX.utils.aoa_to_sheet(rows);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'San pham');XLSX.writeFile(wb,'template-import-san-pham.xlsx')}

 async function saveProductQr(product){try{const blob=await qrPngBlob(product.sku,800);const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`${safeFileName(product.name)}_${safeFileName(product.variant||'')}_${safeFileName(product.sku)}.png`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);notify('Đã tải mã QR sản phẩm')}catch(e){notify('Không thể tạo ảnh QR: '+(e instanceof Error ? e.message : 'Không thể tạo ảnh QR. Hãy thử lại hoặc tải từng mã QR.'))}}
 async function exportAllProductQrs(){if(!products.length){notify('Chưa có sản phẩm để xuất QR');return}setBusy(true);try{const files=[];for(let i=0;i<products.length;i++){const p=products[i],blob=await qrPngBlob(p.sku,640);const filename=`Ma-QR-san-pham/${String(i+1).padStart(3,'0')}_${safeFileName(p.name)}_${safeFileName(p.variant||'')}_${safeFileName(p.sku)}.png`;files.push({name:filename,blob})}const content=await makeZip(files);const url=URL.createObjectURL(content),a=document.createElement('a');a.href=url;a.download=`Ma-QR-san-pham-${new Date().toISOString().slice(0,10)}.zip`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);notify(`Đã xuất ${products.length} mã QR vào file ZIP`)}catch(e){notify('Xuất QR thất bại: '+(e instanceof Error ? e.message : 'Không thể tạo ảnh QR. Hãy thử lại hoặc tải từng mã QR.'))}finally{setBusy(false)}}
 async function saveSettings(e){e.preventDefault();const{error}=await supabase.from('app_settings').update({low_stock_threshold:Number(settings.low_stock_threshold),momo_qr_url:settings.momo_qr_url||null,updated_at:new Date().toISOString()}).eq('id',1);if(error)notify(error.message);else notify('Đã lưu cài đặt')}
 async function createStaff(e){e.preventDefault();notify('Tạo tài khoản nhân viên qua Supabase Auth → Users → Add user; hồ sơ sẽ tự tạo. Sau đó đặt role trong mục quản lý tài khoản.');}
 async function startScan(){setScan(true);setTimeout(async()=>{try{const scanner=new Html5Qrcode('reader');await scanner.start({facingMode:'environment'},{fps:10,qrbox:220},decoded=>{setQuery(decoded);scanner.stop().then(()=>setScan(false))})}catch(e){notify('Không mở được camera. Kiểm tra quyền camera và HTTPS.');setScan(false)}},100)}
 if(loading)return <div className="center">Đang tải Mini POS…</div>;
 if(!session&&!guest)return <div className="login"><form className="loginbox" onSubmit={signIn}><div className="logo">Ban Hành Chánh - Thiếu nhi GX Vĩnh Hội</div><h1>Đăng nhập Admin</h1><p>Khu vực quản trị hệ thống</p>{!configured&&<div className="alert">Chưa cấu hình Supabase. Tạo file .env theo hướng dẫn.</div>}<label>Email</label><input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/><label>Mật khẩu</label><input type="password" value={password} onChange={e=>setPassword(e.target.value)} required/>{authError&&<div className="error">{authError}</div>}<button className="primary full">Đăng nhập Admin</button><button type="button" className="secondary full" onClick={()=>setGuest(true)}>Vào bán hàng – không cần đăng nhập</button><small>Nhân viên chọn Vào bán hàng. Chỉ Admin cần tài khoản.</small></form></div>;
 return <><header><button className="iconbtn mobileonly" onClick={()=>setMobileNav(!mobileNav)}><Menu/></button><div className="brand">Ban Hành Chánh - Thiếu nhi GX Vĩnh Hội</div><div className="user"><span><b>{guest?'Bán hàng':(profile?.full_name||session?.user.email)}</b><small>{guest?'Nhân viên không đăng nhập':'Admin'}</small></span>{guest?<button className="iconbtn" onClick={()=>{setGuest(false);setPage('pos')}}>Thoát</button>:<button className="iconbtn" onClick={signOut}><LogOut size={18}/></button>}</div></header><div className="app"><aside className={mobileNav?'open':''}><button onClick={()=>{setPage('pos');setMobileNav(false)}} className={page==='pos'?'active':''}><ShoppingCart/> Bán hàng</button>{admin&&<><button onClick={()=>{setPage('products');setMobileNav(false)}} className={page==='products'?'active':''}><Package/> Sản phẩm</button><button onClick={()=>{setPage('inventory');setMobileNav(false)}} className={page==='inventory'?'active':''}><Boxes/> Tồn kho</button></>}<button onClick={()=>{setPage('orders');setMobileNav(false)}} className={page==='orders'?'active':''}><ClipboardList/> Đơn hàng</button>{admin&&<button onClick={()=>{setPage('settings');setMobileNav(false)}} className={page==='settings'?'active':''}><Settings/> Cài đặt</button>}</aside><main>
 {page==='pos'&&<><div className="heading"><div><h1>Bán hàng</h1><p>Quét QR hoặc tìm SKU / tên sản phẩm.</p></div><button className="secondary" onClick={loadAll}><RefreshCw size={16}/> Làm mới</button></div><div className="posgrid"><section className="panel"><label>Nhân viên bán hàng</label><input value={seller} onChange={e=>setSeller(e.target.value)} placeholder="Tên nhân viên" required/><div className="searchrow"><Search/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Nhập SKU hoặc tên sản phẩm…"/><button className="secondary" onClick={startScan}><Camera size={17}/></button></div>{scan&&<div id="reader" className="reader"/>}{query&&<div className="suggestions">{filtered.slice(0,8).map(p=><button key={p.sku} disabled={p.stock<1&&!isPreorder} onClick={()=>add(p)}><span><b>{p.name}</b>{p.description&&<small className="product-description">{p.description}</small>}<small>{p.sku} · {p.variant} · Còn {p.stock}</small></span><b>{money(p.price)}</b></button>)}</div>}<h3>Sản phẩm</h3><div className="category-tabs">{PRODUCT_CATEGORIES.map(c=><button key={c} className={activeCategory===c?'category-tab active':'category-tab'} onClick={()=>{setActiveCategory(c);setQuery('')}}>{c}<span>{products.filter(p=>(p.category||'ÁO')===c).length}</span></button>)}</div><div className="productgrid">{visibleProducts.map(p=><button className="producttile" key={p.sku} onClick={()=>add(p)} disabled={p.stock<1&&!isPreorder}><b>{p.name}</b>{p.description&&<small className="product-description">{p.description}</small>}<small>{p.sku} · {p.variant}</small><strong>{money(p.price)}</strong><small>Còn {p.stock}</small></button>)}</div></section><section className="panel"><h2><ShoppingCart/> Giỏ hàng</h2>{cartItems.length===0?<p className="muted">Chưa có sản phẩm.</p>:cartItems.map(x=><div className="cartline" key={x.product.sku}><div><b>{x.product.name}</b>{x.product.description&&<small className="product-description">{x.product.description}</small>}<small>{x.product.sku} · {x.product.variant}</small><div className="qty"><button onClick={()=>qty(x.product.sku,-1)}><Minus size={14}/></button>{x.qty}<button onClick={()=>qty(x.product.sku,1)}><Plus size={14}/></button><button onClick={()=>setCart(c=>{let z={...c};delete z[x.product.sku];return z})}><Trash2 size={14}/></button></div></div><b>{money(x.product.price*x.qty)}</b></div>)}<div className="total"><span>Tổng thanh toán</span><b>{money(total)}</b></div><div className="order-mode-tabs"><button type="button" className={!isPreorder?'active':''} onClick={()=>{setIsPreorder(false);setCart(c=>Object.fromEntries(Object.entries(c).map(([sku,n])=>[sku,Math.min(n,products.find(p=>p.sku===sku)?.stock||0)]).filter(([,n])=>n>0)))}}>Đặt hàng</button><button type="button" className={isPreorder?'active':''} onClick={()=>setIsPreorder(true)}>Đặt hàng trước</button></div><label className="order-note-label">Ghi chú (không bắt buộc)</label><textarea className="order-note-input" rows={2} value={orderNote} onChange={e=>setOrderNote(e.target.value)} placeholder="Nhập ghi chú cho đơn hàng..."/>{isPreorder?<><p className="preorder-hint">Đơn đặt trước dành cho sản phẩm hết hàng, BHC sẽ đặt thêm & gửi hàng sau.</p><label>Phương thức thanh toán</label><button disabled={!cartItems.length||busy} className="primary full preorder-cash" onClick={()=>checkout('Tiền mặt')}>Thanh toán tiền mặt</button><button disabled={!cartItems.length||busy} className="momo full preorder-transfer" onClick={()=>checkout('Chuyển khoản MoMo')}>Chuyển khoản MoMo</button><button disabled={!cartItems.length||busy} className="primary full preorder-cod" onClick={()=>checkout('Thanh toán khi nhận hàng')}>Thanh toán khi nhận hàng</button></>:<><button disabled={!cartItems.length||busy} className="primary full" onClick={()=>checkout('Tiền mặt')}>Thanh toán tiền mặt</button><button disabled={!cartItems.length||busy} className="momo full" onClick={()=>checkout('Chuyển khoản MoMo')}>Chuyển khoản MoMo</button></>}</section></div></>}
 {admin&&page==='products'&&<><div className="heading"><div><h1>Quản lý sản phẩm</h1><p>Thêm, sửa, xóa và nhập danh sách sản phẩm.</p></div><button className="primary" onClick={()=>{setForm({sku:'',name:'',description:'',category:'ÁO',variant:'',price:'',stock:''});setEditing(false);setModal({type:'product'})}}><Plus/> Thêm sản phẩm</button></div><div className="toolbar"><label className="upload secondary"><Upload/> Import Excel/CSV<input type="file" accept=".xlsx,.xls,.csv" onChange={e=>e.target.files[0]&&importFile(e.target.files[0])}/></label><button className="secondary" onClick={downloadImportTemplate}><Download/> Tải template Import</button><button className="secondary" onClick={exportCsv}><Download/> Xuất tồn kho</button><button className="secondary" disabled={busy||!products.length} onClick={exportAllProductQrs}><Download/> Xuất toàn bộ mã QR ({products.length})</button></div><div className="tablewrap"><table><thead><tr><th>SKU</th><th>Sản phẩm</th><th>Phân loại</th><th>Size</th><th>Giá</th><th>Tồn</th><th>Thao tác</th></tr></thead><tbody>{products.map(p=><tr key={p.sku}><td>{p.sku}</td><td><div className="product-name-cell"><b>{p.name}</b>{p.description&&<small className="product-description">{p.description}</small>}</div></td><td>{p.category||'ÁO'}</td><td>{p.variant}</td><td>{money(p.price)}</td><td>{p.stock}</td><td className="actions"><button className="secondary sm" onClick={()=>setModal({type:'qr',product:p})}><QrCode/></button><button className="secondary sm" onClick={()=>{setForm({...p,price:String(p.price),stock:String(p.stock)});setEditing(true);setModal({type:'product'})}}>Sửa</button><button className="danger sm" onClick={()=>removeProduct(p)}>Xóa</button></td></tr>)}</tbody></table></div></>}
 {admin&&page==='inventory'&&<><div className="heading"><div><h1>Tồn kho</h1><p>Cảnh báo sản phẩm sắp hết hàng.</p></div><button className="secondary" onClick={exportCsv}><Download/> Xuất CSV</button></div><div className="tablewrap"><table><thead><tr><th>SKU</th><th>Sản phẩm</th><th>Phân loại</th><th>Tồn kho</th><th>Trạng thái</th></tr></thead><tbody>{products.map(p=><tr key={p.sku}><td>{p.sku}</td><td>{p.name}</td><td>{p.variant}</td><td>{p.stock}</td><td><span className={p.stock<=settings.low_stock_threshold?'tag low':'tag ok'}>{p.stock<=settings.low_stock_threshold?'Sắp hết':'Đủ hàng'}</span></td></tr>)}</tbody></table></div></>}
 {page==='orders'&&<><div className="heading"><div><h1>Lịch sử đơn hàng</h1><p>{orders.length} đơn gần nhất</p></div><button className="secondary" onClick={loadAll}><RefreshCw/> Làm mới</button></div><div className="tablewrap"><table><thead><tr><th>Mã đơn</th><th>Thời gian</th><th>Nhân viên</th><th>Sản phẩm</th><th>Thanh toán</th><th>Tổng tiền</th><th>Trạng thái đơn hàng</th><th>Thao tác</th></tr></thead><tbody>{orders.map(o=><tr key={o.id}><td><b>{o.order_code}</b></td><td>{new Date(o.created_at).toLocaleString('vi-VN')}</td><td>{o.seller_name}</td><td>{(o.order_items||[]).map(i=>`${i.product_name} × ${i.quantity}`).join(', ')}{o.note&&<small className="order-note">Ghi chú: {o.note}</small>}</td><td>{o.payment_method}</td><td>{money(o.total)}</td><td><span className={o.status==='Chờ xử lý'?'tag low':'tag ok'}>{o.status||'Hoàn thành'}</span></td><td className="order-actions-cell">{o.status==='Chờ xử lý'&&<button type="button" className="primary sm" disabled={busy||!preorderCanComplete(o)} title={preorderCanComplete(o)?'Nhân viên có thể bấm để hoàn thành đơn':'Chưa đủ tồn kho cho một hoặc nhiều sản phẩm'} onClick={()=>completePreorder(o)}>Hoàn thành</button>} {admin&&<button className="danger sm" disabled={busy} onClick={()=>removeOrder(o)}><Trash2 size={15}/> Xóa</button>}</td></tr>)}</tbody></table></div></>}
 {admin&&page==='settings'&&<><div className="heading"><div><h1>Cài đặt</h1><p>Thiết lập cảnh báo tồn kho và QR thanh toán.</p></div></div><form className="panel settingsform" onSubmit={saveSettings}><label>Ngưỡng cảnh báo tồn kho</label><input type="number" min="0" value={settings.low_stock_threshold} onChange={e=>setSettings({...settings,low_stock_threshold:e.target.value})}/><label>URL ảnh QR MoMo (nếu muốn thay thế QR mặc định)</label><input value={settings.momo_qr_url||''} onChange={e=>setSettings({...settings,momo_qr_url:e.target.value})} placeholder="https://..."/><button className="primary">Lưu cài đặt</button></form><div className="panel"><h3>Tài khoản nhân viên</h3><p>Admin tạo tài khoản trong Supabase → Authentication → Users → Add user. Sau đó hồ sơ nhân viên tự sinh với quyền Staff.</p><p>Để cấp quyền Admin, chạy câu lệnh SQL hướng dẫn trong README.</p></div></>}
 </main></div>
 {modal?.type==='preorder-payment'&&<div className="overlay"><div className="dialog center preorder-payment-dialog"><button className="close" onClick={()=>setModal(null)}><X/></button><h2>Chọn hình thức thanh toán</h2><p>Đơn hàng: <b>{modal.order.order_code}</b></p><p className="muted">Đơn đặt trước – Thanh toán khi nhận hàng</p><button className="primary full" disabled={busy} onClick={()=>choosePreorderPayment(modal.order,'Tiền mặt')}>Tiền mặt</button><button className="momo full" disabled={busy} onClick={()=>choosePreorderPayment(modal.order,'Chuyển khoản MoMo')}>Chuyển khoản</button><button className="secondary full" onClick={()=>setModal(null)}>Đóng</button></div></div>}
 {modal?.type==='product'&&<div className="overlay"><form className="dialog" onSubmit={saveProduct}><button type="button" className="close" onClick={()=>setModal(null)}><X/></button><h2>{editing?'Sửa sản phẩm':'Thêm sản phẩm'}</h2>{[['sku','SKU'],['name','Tên sản phẩm'],['variant','Size'],['price','Giá bán'],['stock','Tồn kho']].map(([k,l])=><label key={k}>{l}<input required={k!=='variant'} disabled={editing&&k==='sku'} type={['price','stock'].includes(k)?'number':'text'} min={['price','stock'].includes(k)?'0':undefined} value={form[k]??''} onChange={e=>setForm({...form,[k]:e.target.value})}/></label>)}<label>Phân loại<select required value={form.category||'ÁO'} onChange={e=>setForm({...form,category:e.target.value})}>{PRODUCT_CATEGORIES.map(c=><option key={c} value={c}>{c}</option>)}</select></label><label>Mô tả<textarea rows={3} placeholder="Nhập mô tả ngắn cho sản phẩm" value={form.description??''} onChange={e=>setForm({...form,description:e.target.value})}/></label><button className="primary full">Lưu sản phẩm</button></form></div>}
 {modal?.type==='qr'&&<div className="overlay" onClick={()=>setModal(null)}><div className="dialog center" onClick={e=>e.stopPropagation()}><button className="close" onClick={()=>setModal(null)}><X/></button><h2>QR sản phẩm · {modal.product.sku}</h2><QRCodeSVG value={modal.product.sku} size={220}/><p><b>{modal.product.name}</b></p><p>{modal.product.variant} · {money(modal.product.price)}</p><div className="qr-actions"><button className="secondary" onClick={()=>saveProductQr(modal.product)}><Download size={16}/> Lưu QR dạng ảnh</button><button className="secondary" onClick={()=>window.print()}>In QR</button></div></div></div>}
 {modal?.type==='payment'&&<div className="overlay"><div className="dialog center"><button className="close" onClick={()=>setModal(null)}><X/></button><h2>{modal.preorderOrder?'Chuyển khoản đơn đặt trước':modal.preorder?'Chuyển khoản đơn đặt trước':'Chờ xác nhận chuyển khoản'}</h2><p>Mã đơn: <b>{modal.code}</b></p><img className="momoqr" src="/momo-qr.jpg"/><h2 className="green">{money(modal.preorderOrder?modal.preorderOrder.total:total)}</h2><p className="transferline">Nội dung chuyển khoản: <b>{modal.code}</b></p><p className="transferline">Vui lòng nhập đúng số tiền đơn hàng khi chuyển khoản.</p><p>MoMo · VU TRAN NGOC HAN</p><div className="alert">Nhân viên kiểm tra giao dịch thực tế trên MoMo trước khi xác nhận.</div><button className="primary full" disabled={busy} onClick={()=>modal.preorderOrder?confirmPreorderPayment(modal.preorderOrder,'Chuyển khoản MoMo'):finishOrder(modal.code,'Chuyển khoản MoMo',!!modal.preorder)}>{modal.preorderOrder?'Đã nhận tiền – Hoàn thành đơn':modal.preorder?'Đã nhận tiền – Tạo đơn đặt trước':'Đã nhận tiền – Hoàn tất đơn'}</button><button className="secondary full" onClick={()=>setModal(null)}>Đóng / Chưa nhận tiền</button></div></div>}
 {toast&&<div className="toast">{toast}</div>}
 </>}
createRoot(document.getElementById('root')).render(<App/>);
