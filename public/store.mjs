export const SHIPPING_CENTS = 2200;
export function visibleProducts(products, category='all', query='', sort='recent') {
  const q=query.toLocaleLowerCase('en-AU').trim();
  const result=products.filter(p=>(category==='all'||p.category===category)&&(!q||`${p.name} ${p.sku||''} ${p.description||''}`.toLocaleLowerCase('en-AU').includes(q)));
  // The catalogue supplies newest first. Sort before pagination so unavailable
  // pieces stay searchable, but never displace a current listing on page one.
  const compare={
    'price-low':(a,b)=>a.price_cents-b.price_cents,
    'price-high':(a,b)=>b.price_cents-a.price_cents,
    name:(a,b)=>a.name.localeCompare(b.name),
    curated:(a,b)=>(a.rank??999)-(b.rank??999)
  }[sort];
  return result.sort((a,b)=>{
    // A missing count is an enquiry, not a confirmed sell-out.
    const availability=Number(a.stock===0)-Number(b.stock===0);
    return availability || (compare ? compare(a,b) : 0);
  });
}
export function cleanCart(cart, products) {
  if(!Array.isArray(cart))return [];
  const merged=new Map();
  for(const row of cart){const p=products.find(p=>p.id===row.id);if(!p||!Number.isInteger(p.stock)||p.stock<=0||!Number.isInteger(row.quantity)||row.quantity<=0)continue;merged.set(p.id,Math.min((merged.get(p.id)||0)+row.quantity,p.stock,99));}
  return [...merged].map(([id,quantity])=>({id,quantity}));
}
export function cartTotals(cart, products, fulfilment='pickup') {
  const rows=cleanCart(cart,products).map(row=>({...row,product:products.find(p=>p.id===row.id)}));
  const subtotal=rows.reduce((s,r)=>s+r.product.price_cents*r.quantity,0);
  const canShip=rows.length>0&&rows.every(r=>r.product.postable===true&&['books','tools'].includes(r.product.category));
  const shipping=fulfilment==='shipping'&&canShip?SHIPPING_CENTS:0;
  // Catalogue amounts already include GST. Extract once from the order total,
  // matching the server's frozen GST amount, rather than adding tax again or
  // summing independently rounded item taxes.
  const total=subtotal+shipping;
  const gst=Math.round(total/11);
  const shippingGst=shipping?200:0;
  const subtotalExGst=subtotal-(gst-shippingGst);
  const shippingExGst=shipping-shippingGst;
  return {rows,subtotal,shipping,total,gst,subtotalExGst,shippingExGst,canShip,fulfilment:fulfilment==='shipping'&&canShip?'shipping':'pickup',quantity:rows.reduce((s,r)=>s+r.quantity,0)};
}
