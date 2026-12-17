const $ = s => document.querySelector(s);
let me = null, services = [], currency = "BDT";
const money = n => new Intl.NumberFormat("en-BD",{style:"currency",currency:"BDT",maximumFractionDigits:2}).format(Number(n||0));
function notice(msg){const el=$("#notice");el.textContent=msg;el.style.display="block";clearTimeout(notice.t);notice.t=setTimeout(()=>el.style.display="none",3500)}
async function api(url, options={}) {
  const res=await fetch(url,{headers:{"Content-Type":"application/json"},...options});
  const data=await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(data.error||"Something went wrong.");
  return data;
}
const formData = form => Object.fromEntries(new FormData(form).entries());
function table(headers, rows){if(!rows.length)return '<p class="muted small">Nothing here yet.</p>';return `<div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function loadServices(){
  const d=await api("/api/services");services=d.services;
  $("#services").innerHTML=services.map(s=>`<div class="service"><b>${esc(s.title)}</b><small>${esc(s.platform)} · ${esc(s.category)}</small><p class="small muted">${esc(s.description)}</p><strong>${money(s.price)} / unit</strong></div>`).join("")||'<p class="muted">No active services.</p>';
  $("#serviceSelect").innerHTML=services.map(s=>`<option value="${s.id}">${esc(s.title)} — ${money(s.price)}/unit</option>`).join("");
  updatePrice();
}
function updatePrice(){const s=services.find(x=>x.id===Number($("#serviceSelect").value));const q=Number($("#orderForm").quantity.value||1);$("#serviceInfo").textContent=s?s.description:"";$("#pricePreview").textContent=s?`Estimated total: ${money(s.price*q)}`:"";}
async function loadCustomer(){
  const [o,d]=await Promise.all([api("/api/orders"),api("/api/deposits")]);
  $("#orders").innerHTML=table(["Order","Service","Quantity","Amount","Status","Date"],o.orders.map(x=>`<tr><td>#${x.id}</td><td>${esc(x.service_title)}</td><td>${x.quantity}</td><td>${money(x.amount)}</td><td>${esc(x.status)}</td><td>${esc(x.created_at)}</td></tr>`));
  $("#deposits").innerHTML=table(["Request","Method","Amount","Reference","Status"],d.deposits.map(x=>`<tr><td>#${x.id}</td><td>${esc(x.method)}</td><td>${money(x.amount)}</td><td>${esc(x.reference)}</td><td>${esc(x.status)}</td></tr>`));
}
async function loadAdmin(){
  if(me.role!=="admin")return;
  const d=await api("/api/admin/overview");
  $("#admin").hidden=false;
  $("#adminOrders").innerHTML=table(["Order","Customer","Service","Amount","Status","Update"],d.orders.map(x=>`<tr><td>#${x.id}</td><td>${esc(x.customer)}</td><td>${esc(x.service_title)}</td><td>${money(x.amount)}</td><td>${esc(x.status)}</td><td><select data-order="${x.id}">${["Pending review","In progress","Completed","Cancelled"].map(s=>`<option ${s===x.status?"selected":""}>${s}</option>`).join("")}</select></td></tr>`));
  $("#adminDeposits").innerHTML=table(["ID","Customer","Method","Amount","Reference","Status","Action"],d.deposits.map(x=>`<tr><td>#${x.id}</td><td>${esc(x.customer)}</td><td>${esc(x.method)}</td><td>${money(x.amount)}</td><td>${esc(x.reference)}</td><td>${esc(x.status)}</td><td>${x.status==="Pending"?`<button data-deposit="${x.id}" data-action="approve">Approve</button> <button class="secondary" data-deposit="${x.id}" data-action="reject">Reject</button>`:"—"}</td></tr>`));
  $("#adminServices").innerHTML=table(["Service","Platform","Price","Active","Action"],d.services.map(x=>`<tr><td>${esc(x.title)}</td><td>${esc(x.platform)}</td><td>${money(x.price)}</td><td>${x.active?"Yes":"No"}</td><td><button class="secondary" data-toggle="${x.id}">${x.active?"Disable":"Enable"}</button></td></tr>`));
}
async function enter(user){
  me=user;$("#auth").hidden=true;$("#app").hidden=false;$("#topUser").innerHTML=`<span class="small">${esc(user.name)}</span> <button class="quiet" id="logout">Log out</button>`;
  $("#logout").onclick=async()=>{await api("/api/logout",{method:"POST"});location.reload()};
  $("#balance").textContent=money(user.balance);$("#userName").textContent=user.name;$("#userRole").textContent=user.role;
  await loadServices();await loadCustomer();await loadAdmin();
}
$("#loginForm").onsubmit=async e=>{e.preventDefault();try{const d=await api("/api/login",{method:"POST",body:JSON.stringify(formData(e.target))});await enter(d.user)}catch(x){notice(x.message)}};
$("#registerForm").onsubmit=async e=>{e.preventDefault();try{const d=await api("/api/register",{method:"POST",body:JSON.stringify(formData(e.target))});await enter(d.user)}catch(x){notice(x.message)}};
$("#orderForm").onsubmit=async e=>{e.preventDefault();try{const d=await api("/api/orders",{method:"POST",body:JSON.stringify(formData(e.target))});notice(d.message);me=d.user;$("#balance").textContent=money(me.balance);await loadCustomer()}catch(x){notice(x.message)}};
$("#depositForm").onsubmit=async e=>{e.preventDefault();try{const d=await api("/api/deposits",{method:"POST",body:JSON.stringify(formData(e.target))});notice(d.message);e.target.reset();await loadCustomer()}catch(x){notice(x.message)}};
$("#serviceSelect").onchange=updatePrice;$("#orderForm").quantity.oninput=updatePrice;
$("#refresh").onclick=async()=>{await loadServices();await loadCustomer();await loadAdmin();notice("Updated.")};
$("#serviceForm").onsubmit=async e=>{e.preventDefault();try{await api("/api/admin/services",{method:"POST",body:JSON.stringify(formData(e.target))});e.target.reset();await loadServices();await loadAdmin();notice("Service added.")}catch(x){notice(x.message)}};
document.addEventListener("change",async e=>{if(e.target.matches("[data-order]")){try{await api(`/api/admin/orders/${e.target.dataset.order}/status`,{method:"POST",body:JSON.stringify({status:e.target.value})});await loadAdmin();notice("Order updated.")}catch(x){notice(x.message)}}});
document.addEventListener("click",async e=>{
  const dep=e.target.closest("[data-deposit]");const tog=e.target.closest("[data-toggle]");
  try{
    if(dep){await api(`/api/admin/deposits/${dep.dataset.deposit}/${dep.dataset.action}`,{method:"POST",body:"{}"});await loadAdmin();await loadCustomer();notice("Deposit reviewed.")}
    if(tog){await api(`/api/admin/services/${tog.dataset.toggle}/toggle`,{method:"POST",body:"{}"});await loadServices();await loadAdmin();notice("Service updated.")}
  }catch(x){notice(x.message)}
});
$("#year").textContent=new Date().getFullYear();
(async()=>{try{const d=await api("/api/me");if(d.user)await enter(d.user)}catch(e){notice(e.message)}})();
