import {visibleProducts,cleanCart,cartTotals} from './store.mjs';
import {ATTEMPT_KEY,createAttemptStore,withPaymentLock,safeSquareReceiptUrl} from './checkout-recovery.mjs';
const $=id=>document.getElementById(id);
const config=window.STORE_CONFIG||{mode:'preview',apiUrl:''};
const money=c=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD',maximumFractionDigits:c%100?2:0}).format(c/100);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={books:'Books',objects:'Objects',tools:'Tools',studio:'Studio goods'};
const pageSize=24,storeTitle=document.title;
let products=[],category='all',query='',sort='recent',start=0,limit=pageSize,cart=[],fulfilment='pickup',ready=false,taxConfirmed=false,squareCard=null,squareConfig=null,toastTimer,paymentBusy=false,statusBusy=false,checkoutSnapshot=null;
let receiptState=null; // Page memory only; never save this bearer URL to browser storage.
const attempts=createAttemptStore({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value),removeItem:key=>localStorage.removeItem(key)});
function syncSavedCart(){try{const saved=JSON.parse(localStorage.getItem('gs-store-bag-v1')||'[]');cart=Array.isArray(saved)?saved:[];}catch{cart=[]}}
syncSavedCart();
const dialogs=['productDialog','bagDialog','checkoutDialog','deliveryDialog'];
for(const id of dialogs){$(id).addEventListener('click',e=>{if(e.target===$(id)){const r=$(id).getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$(id).close();}});}
document.addEventListener('click',e=>{
  const close=e.target.closest('[data-close]');if(close)$(close.dataset.close).close();
  const nav=e.target.closest('[data-category]');
  if(nav){
    if(nav.hasAttribute('data-hero-link')){query='';$('search').value=''}
    setCategory(nav.dataset.category);
  }
  const filter=e.target.closest('[data-filter]');if(filter)setCategory(filter.dataset.filter);
});
$('year').textContent=new Date().getFullYear();
$('openDelivery').onclick=()=>$('deliveryDialog').showModal();
$('openBag').onclick=()=>{if(hasPaymentAttempt()){showRecovery();return;}renderBag();$('bagDialog').showModal()};
$('search').oninput=e=>{query=e.target.value;resetGrid()};
$('sort').onchange=e=>{sort=e.target.value;resetGrid()};
$('clearSearch').onclick=()=>{query='';$('search').value='';setCategory('all')};
function setCategory(value){category=value;document.querySelectorAll('[data-filter]').forEach(b=>{const selected=b.dataset.filter===value;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',selected)});resetGrid()}
function resetGrid(){
  if(start){
    const url=new URL(location.href);
    url.searchParams.delete('page');
    history.replaceState(history.state,'',url);
  }
  start=0;limit=pageSize;renderProducts();
}
const pageLink=page=>page>1?`?page=${page}#collection`:'./#collection';
const productLink=p=>'?product='+encodeURIComponent(p.id);
const newTab=e=>e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button>0;

// Direct page links show one batch. An ordinary click keeps the shopper's
// place and expands the same grid. Filtered searches stay local.
function renderPagination(count){
  const earlier=$('earlierPage');
  earlier.hidden=start===0;
  if(start)earlier.href=pageLink(start/pageSize);
  const end=Math.min(limit,count);
  $('loadedCount').textContent=count?`Showing ${start?start+1+'–':''}${end} of ${count}`:'';
  const canLink=category==='all'&&!query&&sort==='recent';
  let more=$('loadMore');
  if(canLink!==(more.tagName==='A')){
    const control=document.createElement(canLink?'a':'button');
    control.id=more.id;control.className=more.className;control.textContent=more.textContent;
    more.replaceWith(control);more=control;
  }
  more.hidden=end===count;
  if(canLink&&!more.hidden)more.href=pageLink(limit/pageSize+1);
  else more.removeAttribute('href');
  more.onclick=e=>{
    if(canLink&&newTab(e))return;
    e.preventDefault();limit+=pageSize;renderProducts();
  };
}
function openCollection(){
  const params=new URLSearchParams(location.search);
  const page=Number(params.get('page'));
  if(Number.isInteger(page)&&page>1&&page<=Math.ceil(products.length/pageSize)){
    start=(page-1)*pageSize;limit=start+pageSize;
  }
  renderProducts();
  if(hasPaymentAttempt()){showRecovery();checkPaymentStatus();return;}
  if(params.has('product'))openProduct(params.get('product'));
}
function titleParts(p){const split=p.name.split(' — ');return {title:split[0],author:split.slice(1).join(' — ')}}
function safeImage(url){
  if(typeof url!=='string'||!url.trim())return '';
  try{
    const parsed=new URL(url,location.href);
    if(parsed.username||parsed.password||parsed.search||parsed.hash)return '';
    const local=parsed.origin===location.origin&&/^\/assets\/[^/]+\.(?:jpe?g|png|webp)$/i.test(parsed.pathname);
    const photo=parsed.origin==='https://etusezzqkjvbyackadag.supabase.co'&&/^\/storage\/v1\/object\/public\/store-product-photos\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(?:jpg|png|webp)$/.test(parsed.pathname);
    return local||photo?parsed.href:'';
  }catch{return ''}
}
// Counter's three green-background previews have retouched lettering.
// Display the corresponding original photograph inside the cover frame.
// This mapping only applies to those uploads, never to a later replacement.
const coverSources=new Map([
  ['0e452c29-5ac5-4a3e-bc8c-19f0d5f2fa7f.jpg','cbb65431-4993-4724-bb30-544590afa829.jpg'],
  ['78ed460f-cd34-463d-b0e9-aa935aa10b6d.jpg','39de3744-a345-4fe2-b987-fbe7b34b2d4f.jpg'],
  ['9edd7ba6-2369-4d6a-9560-85e352fa9471.jpg','6966f8d9-dfac-42b6-9a7f-b71131185f6a.jpg'],
]);
const coverFallbacks=new Map();
function bookSource(src){
  const file=src.split('/').pop();
  const original=coverSources.get(file);
  if(!original)return src;
  const url=src.slice(0,-file.length)+original;
  coverFallbacks.set(url,src);
  return url;
}
document.addEventListener('error',event=>{
  const img=event.target;
  const fallback=coverFallbacks.get(img.src);
  if(!fallback||!img.closest('.book-frame'))return;
  delete img.closest('.book-frame').dataset.cover;
  img.src=fallback;
},true);
function productImages(p){
  const listed=Array.isArray(p.image_urls)?p.image_urls:[];
  const photos=[...new Set(listed.map(safeImage).filter(Boolean))].slice(0,3);
  if(!photos.length){
    const main=safeImage(p.image_url);
    if(main)photos.push(main);
  }
  return p.category==='books' ? photos.map(bookSource) : photos;
}
function photoControls(p,photos,index){
  const arrow=(direction,path)=>`<button type="button" data-photo-step="${direction}" aria-label="${direction<0?'Previous':'Next'} photo of ${esc(p.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></button>`;
  return `<div class="photo-controls" role="group" aria-label="Photos of ${esc(p.name)}">
    ${arrow(-1,'M15 5l-7 7 7 7')}
    <span class="photo-position" role="status" aria-atomic="true">${index+1} / ${photos.length}</span>
    ${arrow(1,'M9 5l7 7-7 7')}
  </div>`;
}
// Match immutable upload filenames so a replacement or second view
// automatically returns to the normal photograph layout.
const originalCovers=new Map([
  ['6966f8d9-dfac-42b6-9a7f-b71131185f6a.jpg','purest'],
  ['39de3744-a345-4fe2-b987-fbe7b34b2d4f.jpg','hadfield'],
  ['cbb65431-4993-4724-bb30-544590afa829.jpg','pansies'],
]);
function coverFrame(p,src,image){
  if(p.category!=='books')return image;
  const cover=originalCovers.get(src.split('/').pop());
  return `<span class="book-frame"${cover?` data-cover="${cover}"`:''}><span>${image}</span></span>`;
}
function media(p,photos,detail=false,index=0){
  const mediaClass=detail?'detail-media':'product-media';
  if(photos.length){
    const alt=photos.length>1?`${p.name}, photo ${index+1} of ${photos.length}`:p.name;
    const rollover=!detail&&['books','objects','tools'].includes(p.category)?typeArt(p,'product-rollover',true):'';
    return `<div class="${mediaClass}">${coverFrame(p,photos[index],`<img src="${esc(photos[index])}" alt="${esc(alt)}" loading="${detail?'eager':'lazy'}">`)}${rollover}${detail&&photos.length>1?photoControls(p,photos,index):''}</div>`;
  }
  return typeArt(p,mediaClass);
}
function typeArt(p,mediaClass,decorative=false){
  const {title,author}=titleParts(p);
  return `<div class="${mediaClass} type-art ${esc(p.category)}"${decorative?' aria-hidden="true"':''}><span class="plate-top">${p.category==='books'?'THE GARDEN LIBRARY':'GARDENER & SON'}</span><span class="plate-title">${esc(title)}</span>${author?`<span class="plate-author">${esc(author)}</span>`:''}<span class="plate-bottom">${p.category==='books'?'WORDS FOR THE GARDEN':esc(labels[p.category]||'THE STUDIO')}</span></div>`;
}
function wireGallery(host,p,photos,index=0){
  const image=host.querySelector('img'),position=host.querySelector('.photo-position');
  const rollover=host.querySelector('.product-rollover');
  // Let the keyboard user see each photo while keeping focus on the opener.
  if(rollover)rollover.closest('[data-product]').addEventListener('blur',()=>{rollover.hidden=false});
  function move(step){
    index=(index+step+photos.length)%photos.length;
    image.src=photos[index];
    const frame=image.closest('.book-frame');
    if(frame){
      const cover=originalCovers.get(photos[index].split('/').pop());
      if(cover)frame.dataset.cover=cover;
      else delete frame.dataset.cover;
    }
    image.alt=`${p.name}, photo ${index+1} of ${photos.length}`;
    position.textContent=`${index+1} / ${photos.length}`;
  }
  for(const button of host.querySelectorAll('[data-photo-step]')){
    button.onclick=()=>move(Number(button.dataset.photoStep));
  }
  // The detail dialog persists across products. Replace its keyboard handler
  // on each open so arrow keys work from the close button without accumulating.
  host.onkeydown=event=>{
    if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
    event.preventDefault();
    if(rollover&&event.target.matches('[data-product]'))rollover.hidden=true;
    move(event.key==='ArrowLeft'?-1:1);
  };
  return ()=>index;
}
// Display only. The catalogue and payment use GST-inclusive cents. The order
// computes GST once on its total, so don't sum the rounded unit amounts.
function priceExGst(p){
  if(!taxConfirmed||p.category==='books')return null;
  return money(p.price_cents-Math.round(p.price_cents/11));
}
function unitPrice(p,{aud=false,each=false}={}){
  const gross=money(p.price_cents)+(aud?' AUD':'');
  if(!taxConfirmed)return gross;
  const suffix=each?' each':'',net=priceExGst(p);
  return `<span class="unit-price"><span>${gross} incl GST${suffix}</span>${net?` <span class="price-ex">${net} ex GST${suffix}</span>`:''}</span>`;
}
function linePrice(p,quantity){
  if(!taxConfirmed)return money(p.price_cents*quantity);
  if(quantity===1)return unitPrice(p);
  return `<span class="line-total">Line total ${money(p.price_cents*quantity)} incl GST</span> ${unitPrice(p,{each:true})}`;
}
function stockText(p){return p.stock===null?'Availability to confirm':p.stock===0?'Currently unavailable':p.stock===1?'One available':`${p.stock} available`}
function renderProducts(){const visible=visibleProducts(products,category,query,sort);$('resultCount').textContent=`${visible.length} ${visible.length===1?'thing':'things'}${category!=='all'?` · ${labels[category]}`:''}`;
  const cards=visible.slice(start,limit).map(p=>({p,photos:productImages(p)}));
  const grid=$('productGrid');
  grid.innerHTML=cards.map(({p,photos})=>{
    const net=priceExGst(p);
    const priceLabel=money(p.price_cents)+(taxConfirmed?' including GST':'')+(net?`, ${net} excluding GST`:'');
    const card=`<a class="product-card" href="${esc(productLink(p))}" data-product="${esc(p.id)}" aria-haspopup="dialog" aria-label="View ${esc(p.name)}, ${priceLabel}">${media(p,photos)}<span class="product-info"><span class="product-category">${esc(labels[p.category]||'Studio')}</span><span class="product-name">${esc(p.name)}</span><span class="product-bottom">${unitPrice(p)}<span class="availability">${stockText(p)}</span></span></span></a>`;
    // Keep the product opener and the gallery buttons as separate focus targets.
    return photos.length>1?`<div class="product-gallery">${card}<div class="photo-overlay">${photoControls(p,photos,0)}</div></div>`:card;
  }).join('');
  $('emptyState').hidden=visible.length>0;
  renderPagination(visible.length);
  grid.querySelectorAll('[data-product]').forEach((link,i)=>{
    const {p,photos}=cards[i];
    const current=photos.length>1?wireGallery(link.closest('.product-gallery'),p,photos):()=>0;
    link.onclick=e=>{if(newTab(e))return;e.preventDefault();openProduct(p.id,current())};
  });
}
function openProduct(id,initial=0){const p=products.find(p=>p.id===id);if(!p)return;
  const back=new URL(location.href);
  back.searchParams.delete('product');
  $('productDialog').onclose=()=>{
    if($('productDialog').open)return;
    document.title=storeTitle;
    history.replaceState(history.state,'',back);
  };
  document.title=p.name+' — Gardener & Son';
  history.replaceState(history.state,'',productLink(p));
  const photos=productImages(p),index=initial<photos.length?initial:0;
  const available=Number.isInteger(p.stock)&&p.stock>0;const subject=encodeURIComponent(`Store enquiry: ${p.name}`);
  $('productDetail').innerHTML=`<div class="detail-grid">${media(p,photos,true,index)}<div class="detail-copy"><p class="eyebrow">${esc(labels[p.category])}</p><h2 id="productTitle">${esc(p.name)}</h2><p class="detail-price">${unitPrice(p,{aud:true})}</p>${p.description?`<p class="detail-description">${esc(p.description)}</p>`:''}<div class="detail-meta"><p>${stockText(p)}</p><p>${p.postable?'Collect at Auburn or add $22 postage per order within Australia, including GST.':'Collection from Auburn Village.'}</p>${p.sku?`<p>Studio reference ${esc(p.sku)}</p>`:''}</div>${available?'<button class="button dark" id="addToBag">Add to bag</button>':`<a class="button outline" href="mailto:hello@gardenerandson.com?subject=${subject}">Enquire about this item</a>`}<p class="detail-note">${photos.length?'':'Photograph to follow. '}${ready?'Availability is confirmed at checkout.':'Checkout is temporarily unavailable. You can still enquire about this item.'}</p></div></div>`;
  if(photos.length>1)wireGallery($('productDialog'),p,photos,index);
  else $('productDialog').onkeydown=null;
  if(available)$('addToBag').onclick=()=>{addToBag(p.id);};$('productDialog').showModal();
}
function persistCart(){cart=cleanCart(cart,products).map(row=>({...row,quantity:Math.min(row.quantity,20)}));if(!cart.length)fulfilment='pickup';try{localStorage.setItem('gs-store-bag-v1',JSON.stringify(cart))}catch{}$('bagCount').textContent=cart.reduce((s,r)=>s+r.quantity,0);}
function addToBag(id){if(hasPaymentAttempt()){ $('productDialog').close();showRecovery();return;}syncSavedCart();const p=products.find(p=>p.id===id);const row=cart.find(r=>r.id===id);if(row&&row.quantity>=Math.min(p.stock,20)){toast('The available quantity is already in your bag.');return;}if(row)row.quantity++;else{if(cart.length>=50){toast('Please check out this bag before adding more items.');return;}cart.push({id,quantity:1});}persistCart();toast('Added to your bag.');$('productDialog').close();}
function toast(text){$('toast').textContent=text;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),2600)}
function renderBag(){if(hasPaymentAttempt()){showRecovery();return;}syncSavedCart();const totals=cartTotals(cart,products,fulfilment);fulfilment=totals.fulfilment;if(!totals.rows.length){$('bagItems').innerHTML='<div class="empty-bag"><h3>A little room for something good.</h3><p>Your bag is empty.</p><button class="button outline" data-close="bagDialog">Explore the store</button></div>';$('bagFooter').innerHTML='';return;}
  $('bagItems').innerHTML=totals.rows.map(({product:p,quantity})=>{const image=productImages(p)[0];return `<div class="bag-item"><div class="bag-image">${image?coverFrame(p,image,`<img src="${esc(image)}" alt="${esc(p.name)}">`):esc(labels[p.category])}</div><div><h3>${esc(p.name)}</h3><span class="price">${linePrice(p,quantity)}</span><div class="bag-item-controls"><div class="qty-control"><button data-qty="${p.id}" data-delta="-1" aria-label="Decrease ${esc(p.name)} quantity">−</button><span>${quantity}</span><button data-qty="${p.id}" data-delta="1" aria-label="Increase ${esc(p.name)} quantity" ${quantity>=Math.min(p.stock,20)?'disabled':''}>+</button></div><button class="remove-button" data-remove="${p.id}">Remove</button></div></div></div>`}).join('');
  $('bagFooter').innerHTML=`<div class="bag-summary">${totalsMarkup(totals)}<p>${totals.canShip?'Free Auburn collection or $22 postage within Australia, including GST.':'Your bag contains an item for collection at Auburn.'}</p><button id="beginCheckout" class="button dark">${ready?'Continue to checkout':'Review your bag'}</button>${!ready?'<p>Checkout is temporarily unavailable. No payment will be taken.</p>':''}</div>`;
  document.querySelectorAll('[data-qty]').forEach(b=>b.onclick=()=>{if(hasPaymentAttempt()){showRecovery();return;}syncSavedCart();const row=cart.find(r=>r.id===b.dataset.qty);if(!row){renderBag();return;}row.quantity+=Number(b.dataset.delta);persistCart();renderBag()});document.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{if(hasPaymentAttempt()){showRecovery();return;}syncSavedCart();cart=cart.filter(r=>r.id!==b.dataset.remove);persistCart();renderBag()});$('beginCheckout').onclick=()=>{$('bagDialog').close();openCheckout()};
}
function totalsMarkup(t){return taxConfirmed?`<div class="totals-row"><span>Subtotal before GST</span><span>${money(t.subtotalExGst)}</span></div><div class="totals-row"><span>${t.fulfilment==='shipping'?'Postage before GST':'Auburn collection'}</span><span>${t.shipping?money(t.shippingExGst):'Free'}</span></div><div class="totals-row"><span>GST (10%)</span><span>${money(t.gst)}</span></div><div class="totals-row total"><span>Total · AUD</span><span>${money(t.total)}</span></div>`:`<div class="totals-row"><span>Items</span><span>${money(t.subtotal)}</span></div><div class="totals-row"><span>${t.fulfilment==='shipping'?'Australia-wide postage':'Auburn collection'}</span><span>${t.shipping?money(t.shipping):'Free'}</span></div><div class="totals-row total"><span>Total · AUD</span><span>${money(t.total)}</span></div>`}
function checkoutSignature(t){return JSON.stringify({items:t.rows.map(({id,quantity})=>({id,quantity})).sort((a,b)=>a.id.localeCompare(b.id)),fulfilment:t.fulfilment,total:t.total});}
function openCheckout(){if(hasPaymentAttempt()){showRecovery();return;}syncSavedCart();const t=cartTotals(cart,products,fulfilment);if(!t.rows.length)return;fulfilment=t.fulfilment;checkoutSnapshot=checkoutSignature(t);
  $('checkoutBody').innerHTML=`<ul class="checkout-lines">${t.rows.map(r=>`<li>${r.quantity} × ${esc(r.product.name)}<span class="price">${linePrice(r.product,r.quantity)}</span></li>`).join('')}</ul><fieldset class="fulfilment-options"><legend>How would you like your order?</legend><label><input type="radio" name="fulfilment" value="pickup" ${fulfilment==='pickup'?'checked':''}><span>Collect at Auburn · Free<small>140 Auburn Road, Hawthorn</small></span></label><label><input type="radio" name="fulfilment" value="shipping" ${fulfilment==='shipping'?'checked':''} ${t.canShip?'':'disabled'}><span>Post within Australia · $22<small>Including GST · Books and tools only${t.canShip?'':'. Your bag contains an item for collection.'}</small></span></label></fieldset><div id="checkoutTotals">${totalsMarkup(t)}</div>${ready?`<form id="paymentForm"><div class="checkout-fields"><label>Full name<input name="name" autocomplete="name" maxlength="120" required></label><label>Email<input name="email" type="email" autocomplete="email" maxlength="254" required></label><label class="full">Phone (optional)<input name="phone" type="tel" autocomplete="tel" maxlength="40"></label><div id="shippingFields" class="full" ${fulfilment==='pickup'?'hidden':''}><div class="checkout-fields"><label class="full">Street address<input name="line1" autocomplete="address-line1" maxlength="200"></label><label>Suburb<input name="city" autocomplete="address-level2" maxlength="100"></label><label>State<select name="state" autocomplete="address-level1"><option value="VIC">VIC</option><option value="NSW">NSW</option><option value="QLD">QLD</option><option value="ACT">ACT</option><option value="SA">SA</option><option value="WA">WA</option><option value="TAS">TAS</option><option value="NT">NT</option></select></label><label>Postcode<input name="postal_code" autocomplete="postal-code" pattern="[0-9]{4}" maxlength="4"></label></div></div></div><div id="cardContainer"></div><p id="paymentStatus" role="status"></p><button id="payButton" type="submit" class="button dark">Pay ${money(t.total)}</button></form>`:'<div class="preview-note"><strong>Checkout is temporarily unavailable.</strong><br>Your bag is saved, but no stock has been reserved and no order or payment has been created. Please try again later or contact hello@gardenerandson.com.</div><button class="button outline" data-close="checkoutDialog">Keep browsing</button>'}`;
  document.querySelectorAll('[name=fulfilment]').forEach(input=>input.onchange=()=>{if(paymentBusy)return;fulfilment=input.value;const next=cartTotals(cart,products,fulfilment);checkoutSnapshot=checkoutSignature(next);$('checkoutTotals').innerHTML=totalsMarkup(next);if($('shippingFields')){$('shippingFields').hidden=fulfilment!=='shipping';$('shippingFields').querySelectorAll('input').forEach(i=>i.required=fulfilment==='shipping');$('payButton').textContent=`Pay ${money(next.total)}`;}});
  $('checkoutDialog').showModal();if(ready){setupSquare().catch(()=>{$('paymentStatus').textContent='Card payments are temporarily unavailable. Please try again later.';$('payButton').disabled=true;});$('paymentForm').onsubmit=pay;}
}
async function setupSquare(){if(!squareConfig){const r=await fetch(`${config.apiUrl}/config`);if(!r.ok)throw Error();squareConfig=await r.json();}if(!window.Square){await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=squareConfig.environment==='production'?'https://web.squarecdn.com/v1/square.js':'https://sandbox.web.squarecdn.com/v1/square.js';script.onload=resolve;script.onerror=reject;document.head.append(script);});}if(squareCard){await squareCard.destroy();squareCard=null;}const payments=window.Square.payments(squareConfig.application_id,squareConfig.location_id);squareCard=await payments.card();await squareCard.attach('#cardContainer');}
function hasPaymentAttempt(){
  try{return Boolean(attempts.read());}catch{return true;}
}
function recoveryContact(id=''){
  const subject=encodeURIComponent(`Store payment enquiry${id?': '+id:''}`);
  return `<a class="button outline" href="mailto:hello@gardenerandson.com?subject=${subject}">Contact the studio</a>`;
}
// Only show the paid order's recorded GST. Older orders may have no tax detail.
function paidGst(attempt,result){
  return result.total_cents===attempt.total_cents&&result.total_cents>0&&
    Number.isSafeInteger(result.gst_cents)&&result.gst_cents===Math.round(result.total_cents/11)
      ?result.gst_cents:null;
}
function rememberReceipt(attempt,result){
  if(attempt.phase!=='paid'||result.order_id!==attempt.id||result.status!=='paid')return;
  const url=safeSquareReceiptUrl(result.receipt_url,squareConfig?.environment||config.squareEnvironment);
  receiptState={id:attempt.id,url,gstCents:paidGst(attempt,result),busy:false,attempted:!!url,message:''};
}
function renderReceiptAccess(attempt){
  const target=$('receiptAccess');if(!target||attempt.phase!=='paid')return;
  if(receiptState?.id!==attempt.id)receiptState={id:attempt.id,url:null,gstCents:null,busy:false,attempted:false,message:''};
  const state=receiptState;
  $('paidGst').textContent=state.gstCents===null?'':` (includes ${money(state.gstCents)} GST)`;
  target.innerHTML=state.url?`<p><a class="button outline" href="${esc(state.url)}" target="_blank" rel="noopener noreferrer">View Square payment receipt</a></p>`:
    `<p role="status">${esc(state.busy?'Loading your payment receipt…':state.message)}</p><button class="button outline" id="getReceipt" ${state.busy?'disabled':''}>${state.busy?'Loading receipt…':'Get Square payment receipt'}</button>`;
  if($('getReceipt'))$('getReceipt').onclick=()=>loadPaidReceipt(attempt);
}
async function loadPaidReceipt(attempt){
  if(attempt.phase!=='paid'||receiptState?.id!==attempt.id||receiptState.busy||receiptState.url)return;
  const state=receiptState;state.busy=true;state.attempted=true;state.message='';renderReceiptAccess(attempt);
  // Receipt retrieval is optional and does not hold the payment lock or mutate
  // the saved outcome. A customer can continue browsing during this read.
  try{
    const current=attempts.read();
    if(current?.id!==attempt.id||current.phase!=='paid')return;
    if(!config.apiUrl||attempt.api_url!==config.apiUrl)throw Error();
    const response=await fetch(`${attempt.api_url}/status`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({order_id:attempt.id,recovery_token:attempt.recovery_token}),cache:'no-store'});
    if(!response.ok)throw Error();
    const result=await response.json();
    if(result.order_id!==attempt.id||result.status!=='paid')throw Error();
    state.gstCents=paidGst(attempt,result)??state.gstCents;
    const url=safeSquareReceiptUrl(result.receipt_url,squareConfig?.environment||config.squareEnvironment);
    if(!url)throw Error();
    state.url=url;
  }catch{
    state.message='Your payment is recorded. The receipt is unavailable right now; please contact the studio with your reference if you need a copy.';
  }finally{
    state.busy=false;
    let current;try{current=attempts.read();}catch{return;}
    if(receiptState===state&&current?.id===attempt.id&&current.phase==='paid'&&$('checkoutDialog').open)renderReceiptAccess(current);
  }
}
function showRecovery(message=''){
  $('bagDialog').close();
  let attempt;
  try{attempt=attempts.read();}catch(error){
    $('checkoutBody').innerHTML=`<p role="status">${esc(error.message)}</p>${recoveryContact()}`;
    if(!$('checkoutDialog').open)$('checkoutDialog').showModal();return;
  }
  if(!attempt)return;
  const paid=attempt.phase==='paid',failed=attempt.phase==='failed';
  const title=paid?'Payment received.':failed?'No payment was completed.':'Your payment is being checked.';
  const detail=paid?(attempt.fulfilment==='pickup'?'Please wait for the studio to confirm your order is ready for collection.':'Your order is being prepared for postage.'):
    failed?'This attempt has closed. You can review your bag and try again.':'Please do not pay again. Your basket and payment reference are saved on this browser, including if you close this page.';
  const lines=attempt.items.map(row=>`${row.quantity} × ${esc(products.find(p=>p.id===row.id)?.name||'Studio item')}`).join('<br>');
  $('checkoutBody').innerHTML=`<p class="preview-note"><strong>${title}</strong><br>Reference: ${esc(attempt.id)}<br>Total: ${money(attempt.total_cents)}${paid?'<span id="paidGst"></span>':''}</p><p>${lines}</p><p>${detail}</p><p id="recoveryStatus" role="status">${esc(message)}</p>${paid?'<div id="receiptAccess"></div>':''}${paid||failed?`<button class="button dark" id="finishRecovery">${paid?'Continue browsing':'Review your bag'}</button>`:'<button class="button dark" id="checkPayment">Check payment status</button>'}${recoveryContact(attempt.id)}`;
  if(!$('checkoutDialog').open)$('checkoutDialog').showModal();
  if(paid){renderReceiptAccess(attempt);if(!receiptState.attempted)loadPaidReceipt(attempt);}
  if(paid||failed){
    $('finishRecovery').onclick=async()=>{
      try{await withPaymentLock(navigator.locks,async()=>{const current=attempts.read();if(!current||current.id!==attempt.id)return;cart=current.phase==='paid'?[]:current.items;attempts.clear(current.id);receiptState=null;persistCart();});$('checkoutDialog').close();await load();}
      catch(error){showRecovery(error.message);}
    };
  }else{
    $('checkPayment').disabled=statusBusy||paymentBusy;
    $('checkPayment').onclick=checkPaymentStatus;
  }
}
async function checkPaymentStatus(){
  if(statusBusy||paymentBusy)return;
  statusBusy=true;
  try{
    await withPaymentLock(navigator.locks,async()=>{
      const attempt=attempts.read();if(!attempt){$('checkoutDialog').close();return;}
      if(attempt.phase==='prepared'){
        // No POST can run until submitted is durably saved. Owning the browser
        // lock proves no other tab is still preparing this attempt.
        attempts.clear(attempt.id);$('checkoutDialog').close();toast('No payment was sent. You can review your bag.');return;
      }
      if(['paid','failed'].includes(attempt.phase)){showRecovery();return;}
      if(!config.apiUrl||attempt.api_url!==config.apiUrl)throw Error('Please contact the studio with this reference. The saved payment connection has changed.');
      showRecovery('Checking the saved payment reference…');
      const response=await fetch(`${attempt.api_url}/status`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({order_id:attempt.id,recovery_token:attempt.recovery_token}),cache:'no-store'});
      if(!response.ok)throw Error('Confirmation is temporarily unavailable. Your reference is saved; please do not pay again.');
      const result=await response.json();
      const updated=attempts.observe(attempt.id,result);
      rememberReceipt(updated,result);
      if(updated.phase==='paid'){cart=[];persistCart();}
      showRecovery(result.status==='not_found'?'The order has not been located yet. This does not confirm that payment failed. Please contact the studio before trying again.':'');
    });
  }catch(error){showRecovery(error.message||'Confirmation is unavailable. Please do not pay again.');}
  finally{statusBusy=false;const button=$('checkPayment');if(button)button.disabled=paymentBusy;}
}
window.addEventListener('storage',event=>{
  if(event.key!==ATTEMPT_KEY&&event.key!=='gs-store-bag-v1')return;
  // A second tab must not restore a paid basket from its stale in-memory cart.
  // Read the current bag even when several storage events arrive together.
  syncSavedCart();
  if(hasPaymentAttempt())showRecovery('This payment is being handled in another store tab.');
  else if($('checkPayment')||$('finishRecovery')){$('checkoutDialog').close();load();}
  else if($('bagDialog').open)renderBag();
});
async function pay(e){
  e.preventDefault();if(paymentBusy)return;
  paymentBusy=true;
  const formElement=$('paymentForm');
  const button=$('payButton');button.disabled=true;
  $('paymentStatus').textContent='Checking your order…';
  // Disable the whole form and fulfilment choice during tokenization/submission.
  const form=new FormData(formElement);
  formElement.querySelectorAll('input,select,button').forEach(el=>el.disabled=true);
  document.querySelectorAll('[name=fulfilment]').forEach(el=>el.disabled=true);
  try{
    await withPaymentLock(navigator.locks,async()=>{
      if(attempts.read()){showRecovery();return;}
      syncSavedCart();
      const t=cartTotals(cart,products,fulfilment);
      if(checkoutSignature(t)!==checkoutSnapshot)throw Error('Your bag changed in another tab. Please reopen checkout and review it before paying.');
      const customer={name:String(form.get('name')||'').trim(),email:String(form.get('email')||'').trim(),phone:String(form.get('phone')||'').trim()||undefined};
      if(t.fulfilment==='shipping')customer.address={line1:String(form.get('line1')||'').trim(),city:String(form.get('city')||'').trim(),state:form.get('state'),postcode:form.get('postal_code'),country:'AU'};
      if(!customer.name||!customer.email||!t.rows.length)throw Error('Please check your contact details and basket.');
      if(customer.address&&(!customer.address.line1||!customer.address.city||!/^\d{4}$/.test(customer.address.postcode||'')))throw Error('Please complete the Australian delivery address.');
      const attempt=attempts.begin({items:t.rows.map(({id,quantity})=>({id,quantity})),fulfilment:t.fulfilment,total_cents:t.total,api_url:config.apiUrl});
      let submitted=false;
      try{
        if(!squareCard)throw Error('Card payments are still loading. Please try again shortly.');
        const token=await squareCard.tokenize({amount:(t.total/100).toFixed(2),currencyCode:'AUD',intent:'CHARGE',customerInitiated:true,sellerKeyedIn:false,billingContact:{email:customer.email}});
        if(token.status!=='OK')throw Error('Please check your card details.');
        attempts.submitted(attempt.id);submitted=true;
        const response=await fetch(`${config.apiUrl}/checkout`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:attempt.items,fulfilment:attempt.fulfilment,customer,idempotency_key:attempt.id,recovery_token:attempt.recovery_token,source_id:token.token})});
        const result=await response.json();
        if(!response.ok&&result.status!=='failed'){
          if(result.error?.new_attempt_allowed===true){attempts.rejectedBeforePayment(attempt.id);showRecovery(result.error.message);return;}
          throw Error('Payment confirmation is unavailable. Please do not pay again.');
        }
        const updated=attempts.observe(attempt.id,result);
        rememberReceipt(updated,result);
        if(updated.phase==='paid'){cart=[];persistCart();}
        showRecovery();
      }catch(error){
        if(!submitted){attempts.clear(attempt.id);throw error;}
        showRecovery(error.message||'Payment confirmation is unavailable. Please do not pay again.');
      }
    });
  }catch(error){
    if(hasPaymentAttempt())showRecovery(error.message);
    else if($('paymentStatus'))$('paymentStatus').textContent=error.message||'No payment was sent. Please try again.';
  }finally{
    paymentBusy=false;
    if(!hasPaymentAttempt()&&formElement.isConnected){formElement.querySelectorAll('input,select,button').forEach(el=>el.disabled=false);document.querySelectorAll('[name=fulfilment]').forEach(el=>el.disabled=el.value==='shipping'&&!cartTotals(cart,products).canShip);}
    const check=$('checkPayment');if(check)check.disabled=statusBusy;
  }
}
async function load(){try{const response=await fetch(config.apiUrl?`${config.apiUrl}/catalog`:'catalog.json',{cache:'no-store'});if(!response.ok)throw Error('Catalogue unavailable');const data=await response.json();products=data.products.filter(p=>p.id&&p.name&&Number.isSafeInteger(p.price_cents)&&p.price_cents>=0);taxConfirmed=data.prices_include_gst===true&&data.gst_rate_percent===10&&data.shipping_cents===2200;ready=config.mode==='live'&&data.commerce_enabled===true&&!!config.apiUrl&&taxConfirmed;$('previewBanner').hidden=ready;$('pricesTaxNote').hidden=!taxConfirmed;syncSavedCart();persistCart();openCollection();}catch{ready=false;$('previewBanner').hidden=false;$('resultCount').textContent='The collection could not be loaded.';$('productGrid').innerHTML='<p>Please refresh, or contact hello@gardenerandson.com for help.</p>';if(hasPaymentAttempt())showRecovery();}}
load();
