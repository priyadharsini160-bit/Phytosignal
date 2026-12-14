"use strict";
const $ = id => document.getElementById(id);
const all = selector => [...document.querySelectorAll(selector)];
const compounds = [
  {cid:"969516", name:"Curcumin", plant:"Turmeric", species:"Curcuma longa", family:"Curcuminoid"},
  {cid:"5280343", name:"Quercetin", plant:"Onion", species:"Allium cepa", family:"Flavonol"},
  {cid:"65064", name:"EGCG", plant:"Green tea", species:"Camellia sinensis", family:"Catechin"}
];
const targets = {
  ikk:{name:"IKKβ (IKBKB)", accession:"O14920", pdb:"4KIK", chain:"B", string:"IKBKB",
       role:"Catalytic IKK subunit upstream of IκBα degradation. 4KIK is a crystallographic structure. The bundled docking receptor is the prepared chain B kinase domain."},
  rela:{name:"NF-κB p65 (RELA)", accession:"Q04206", pdb:"1VKX", chain:"A", string:"RELA",
        role:"NF-κB transcription factor subunit. 1VKX is a mouse p50/p65–DNA complex supplied as an ortholog reference alongside the human UniProt sequence. Docking requires a compatible receptor chain and a justified binding box."}
};
const pathNotes = [
  "Inflammatory and innate immune signals can activate the canonical NF-κB pathway through receptor-specific adaptors.",
  "The IKK complex includes catalytic IKKα and IKKβ and the regulatory subunit NEMO. IKKβ is the reference docking target.",
  "IKK-mediated phosphorylation enables ubiquitination and proteasomal degradation of IκBα, releasing NF-κB dimers.",
  "Released NF-κB dimers, including p50/p65, can translocate to the nucleus and bind regulatory DNA.",
  "NF-κB can contribute to transcriptional regulation of inflammatory genes. These pathway relationships do not establish an effect of a docked ligand."
];
const icons = {
  molecule:'<path d="m6 7 6 4 6-4m-6 4v7"/><circle cx="5" cy="6" r="2.5"/><circle cx="19" cy="6" r="2.5"/><circle cx="12" cy="12" r="2.5"/><circle cx="12" cy="20" r="2.5"/>',
  flask:'<path d="M9 3h6m-5 0v7L5 18a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 15h8"/><path d="M10 18h.01m4-2h.01"/>',
  chart:'<path d="M4 19h16M7 16v-5m5 5V7m5 9V4"/><circle cx="7" cy="8" r="1"/><circle cx="12" cy="4" r="1"/>'
};
for (const item of all("[data-icon]")) {
  item.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + icons[item.dataset.icon] + "</svg>";
}

const state = {cid:"969516", target:"ikk", fasta:"", fastaSource:"", pdb:"", pdbName:"",
               handoff:null, result:null, source:"", md:[], mdName:"", admet:{}, lead:-1, local:false, busy:false};
const box = {center:"-13.758 -32.094 -73.614", size:"22 22 22"};
const viewers = new Map();
const detector = document.createElement("canvas");
const webgl = Boolean(detector.getContext("webgl2") || detector.getContext("webgl"));
let targetRequest = 0;
let structureRequest = 0;

function esc(value) {
  const entities = {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};
  return String(value ?? "").replace(/[&<>"']/g, c => entities[c]);
}
function msg(id, text, mode = "") {
  $(id).textContent = text;
  $(id).className = "status " + mode;
}
async function get(url, options) {
  const response = await fetch(url, {signal:AbortSignal.timeout(25000), ...options});
  if (!response.ok) throw new Error("Request failed (" + response.status + ").");
  return response;
}
function download(name, text, mime = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], {type:mime}));
  const a = Object.assign(document.createElement("a"), {href:url, download:name});
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
async function fileText(file, limit) {
  if (!file || file.size > limit) throw new Error("Choose a file within the " + limit / 1024 / 1024 + " MB limit.");
  return file.text();
}
function navigate() {
  const pages = all("[data-page]");
  const page = pages.find(p => "#" + p.id === location.hash)?.id || "home";
  for (const item of pages) item.hidden = item.id !== page;
  for (const link of all(".top nav a")) {
    if (link.hash === "#" + page) link.setAttribute("aria-current","page");
    else link.removeAttribute("aria-current");
  }
  if (page === "discovery" && state.pdb) renderTarget();
  if (page === "screening" && state.result) renderPose();
  if (page === "validation") { renderPose(); renderRanks(); }
  if (page === "report") renderReport();
  window.scrollTo(0,0);
}
window.addEventListener("hashchange", navigate);
navigate();

function renderCompounds() {
  $("compounds").innerHTML = compounds.map(c => '<article class="card compound"><h3>' + c.name +
    '</h3><p>' + c.plant + ' · <i>' + c.species + '</i></p><img class="compound-img" src="assets/' +
    c.cid + '.png" alt="PubChem structure diagram of ' + c.name + '"><p>' + c.family +
    '</p><div class="actions"><button type="button" data-compound="' + c.cid + '" aria-pressed="' +
    (c.cid === state.cid) + '">Select</button><a target="_blank" rel="noopener" href="https://pubchem.ncbi.nlm.nih.gov/compound/' +
    c.cid + '">PubChem</a><a href="assets/' + c.cid + '.sdf" download>Save SDF</a></div></article>').join("");
}
renderCompounds();
$("compounds").onclick = e => {
  const button = e.target.closest("[data-compound]");
  if (!button) return;
  state.cid = button.dataset.compound;
  for (const item of all("[data-compound]")) item.setAttribute("aria-pressed", item === button);
};

function parseFasta(text) {
  const lines = text.trim().split(/\r?\n/);
  if (!lines[0].startsWith(">") || lines.slice(1).some(l => l.startsWith(">"))) {
    throw new Error("Provide a single protein FASTA record with a > header.");
  }
  const sequence = lines.slice(1).join("").replace(/\s/g,"").toUpperCase();
  if (!/^[ACDEFGHIKLMNPQRSTVWYBXZJUO]{1,20000}$/.test(sequence)) {
    throw new Error("Sequence must contain 1–20,000 amino-acid codes.");
  }
  return sequence;
}
function showSequence(text, source) {
  const sequence = parseFasta(text);
  state.fasta = text;
  state.fastaSource = source;
  const bins = [0,0,0,0,0];
  $("sequence").innerHTML = [...sequence].map((aa,i) => {
    const match = ["AVILMFWY","STNQC","KRH","DE"].findIndex(group => group.includes(aa));
    const bin = match < 0 ? 4 : match;
    bins[bin]++;
    return '<span class="aa a' + bin + '" title="Residue ' + (i + 1) + '">' + aa + "</span>";
  }).join("");
  $("composition").textContent = sequence.length + " residues · " + bins.map((count,i) =>
    ["hydrophobic","polar","basic","acidic","other"][i] + " " + (100*count/sequence.length).toFixed(1) + "%").join(" · ");
  msg("sequence-origin",source);
}
async function fetchFasta(live) {
  const request = ++targetRequest;
  const {accession} = targets[state.target];
  msg("sequence-origin","Loading FASTA…","busy");
  try {
    const url = live ? "https://rest.uniprot.org/uniprotkb/" + accession + ".fasta" : "assets/" + accession + ".fasta";
    const response = await get(url);
    const data = await response.text();
    if (request === targetRequest) showSequence(data, (live ? "UniProt live · " : "Bundled UniProt sequence · ") + accession);
  } catch (err) {
    if (request === targetRequest) msg("sequence-origin",err.message + " Use the bundled FASTA if needed.","error");
  }
}
function validPdb(text) {
  if (!/^ATOM  .{48}/m.test(text)) throw new Error("No protein ATOM coordinates were found in the PDB file.");
  return text;
}
async function fetchPdb(live) {
  const request = ++structureRequest;
  const {pdb} = targets[state.target];
  msg("structure-status","Loading structure…","busy");
  try {
    const data = validPdb(await (await get(live ? "https://files.rcsb.org/download/" + pdb + ".pdb" : "assets/" + pdb + ".pdb")).text());
    if (request !== structureRequest) return;
    state.pdb = data;
    state.pdbName = pdb + ".pdb";
    renderTarget();
    msg("structure-status",(live ? "Retrieved from RCSB PDB · " : "Bundled RCSB PDB structure · ") + pdb);
  } catch (err) {
    if (request === structureRequest) msg("structure-status",err.message,"error");
  }
}
function targetChange() {
  state.target = $("target").value;
  const target = targets[state.target];
  $("target-info").textContent = target.role;
  $("structure-note").textContent = "Drag to rotate and scroll or pinch to zoom. Reference coordinates are mapped independently of the FASTA.";
  $("rcsb").href = "https://www.rcsb.org/structure/" + target.pdb;
  $("string-link").href = "https://string-db.org/cgi/network?identifiers=" + target.string + "&species=9606";
  state.fasta = "";
  state.fastaSource = "";
  $("sequence").textContent = "";
  $("composition").textContent = "";
  state.pdb = "";
  state.pdbName = "";
  $("target-view").textContent = "";
  viewers.get("target-view")?.observer?.disconnect();
  viewers.delete("target-view");
  fetchFasta(false);
  fetchPdb(false);
}
$("target").onchange = targetChange;
$("sample-fasta").onclick = () => fetchFasta(false);
$("live-fasta").onclick = () => fetchFasta(true);
$("download-fasta").onclick = () => {
  if (state.fasta) download(state.fastaSource.startsWith("Custom") ? "custom.fasta" : targets[state.target].accession + ".fasta",state.fasta);
};
$("fasta-file").onchange = async e => {
  const request = ++targetRequest;
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await fileText(file,1024*1024);
    if (request === targetRequest) showSequence(text,"Custom upload · " + file.name);
  } catch (err) { if (request === targetRequest) msg("sequence-origin",err.message,"error"); }
};
$("retrieve-pdb").onclick = () => fetchPdb(true);
$("download-pdb").onclick = () => { if (state.pdb) download(state.pdbName,state.pdb); };
$("discovery-pdb").onchange = async e => {
  const request = ++structureRequest;
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = validPdb(await fileText(file,5*1024*1024));
    if (request !== structureRequest) return;
    state.pdb = text;
    state.pdbName = file.name;
    msg("structure-status","Custom coordinates · " + file.name);
    renderTarget();
  } catch (err) { if (request === structureRequest) msg("structure-status",err.message,"error"); }
};

const aminoNames = {ALA:"Alanine",ARG:"Arginine",ASN:"Asparagine",ASP:"Aspartate",CYS:"Cysteine",GLN:"Glutamine",GLU:"Glutamate",GLY:"Glycine",HIS:"Histidine",ILE:"Isoleucine",LEU:"Leucine",LYS:"Lysine",MET:"Methionine",PHE:"Phenylalanine",PRO:"Proline",SER:"Serine",THR:"Threonine",TRP:"Tryptophan",TYR:"Tyrosine",VAL:"Valine"};
const pickedAtoms = new Map();
function pickLabel(atom) {
  const residue = atom.resn ? [(aminoNames[atom.resn] ? aminoNames[atom.resn]+" / " : "")+atom.resn, String(atom.resi ?? "") + (atom.icode || "").trim(), "chain " + (atom.chain?.trim() || "—")].join(" · ") : "Ligand";
  return residue + " · atom " + (atom.atom || atom.elem || "?") + " · XYZ (Å) " + [atom.x,atom.y,atom.z].map(n=>Number(n).toFixed(3)).join(", ");
}
function atomReadout(id, atom, pin = false) {
  const output = $(id+"-readout");
  if (!output) return;
  if (pin) pickedAtoms.set(id,atom);
  const selected = atom || pickedAtoms.get(id);
  output.textContent = selected ? pickLabel(selected) : "Hover or tap an atom to see its residue and position.";
}
function viewer(id, pdb, sdf) {
  const container = $(id);
  if (container.closest("[hidden]")) return;
  if (!$(id+"-readout")) {
    const line = document.createElement("p");
    line.id = id+"-readout"; line.className = "atom-readout";
    container.after(line);
  }
  pickedAtoms.delete(id); atomReadout(id,null);
  try {
    if (!webgl || !window.$3Dmol) { canvasViewer(container,pdb,sdf); return; }
    if (!viewers.has(id) || viewers.get(id).observer) {
      viewers.get(id)?.observer?.disconnect();
      container.replaceChildren();
      viewers.set(id,$3Dmol.createViewer(container,{backgroundColor:"#101b30"}));
    }
    const v = viewers.get(id);
    v.removeAllLabels();
    v.removeAllModels();
    v.resize();
    const model = v.addModel(pdb,"pdb");
    model.setStyle({},{cartoon:{color:"spectrum"}});
    if (sdf) {
      const ligand = v.addModel(sdf,"sdf");
      ligand.setStyle({},{stick:{radius:.22,colorscheme:"greenCarbon"},sphere:{scale:.25,colorscheme:"greenCarbon"}});
      model.setStyle({within:{distance:4,sel:{model:ligand.getID()}, byres:true}},
                     {cartoon:{color:"#8d80dd"},stick:{radius:.12,colorscheme:"purpleCarbon"}});
      v.zoomTo({model:ligand.getID()});
      v.zoom(.50);
    } else v.zoomTo();
    v.setClickable({},true,(atom)=>{
      atomReadout(id,atom,true);
      v.removeAllLabels();
      v.addLabel([atom.resn,atom.resi,atom.chain,atom.atom].filter(Boolean).join(" "),{position:atom,fontSize:13,backgroundColor:"#192b38",fontColor:"white",inFront:true});
      v.render();
    });
    v.setHoverable({},true,atom=>atomReadout(id,atom),()=>atomReadout(id,null));
    v.render();
  } catch (err) {
    canvasViewer(container,pdb,sdf);
    console.warn(err);
  }
}
function canvasViewer(container,pdb,sdf) {
  const xyz = (line,offset,width) => [0,1,2].map(i => Number(line.slice(offset+i*width,offset+(i+1)*width)));
  const alpha = pdb.split("\n").filter(l => l.startsWith("ATOM  ") && l.slice(12,16).trim() === "CA")
    .map(l => ({p:xyz(l,30,8),chain:l[21],resn:l.slice(17,20).trim(),resi:l.slice(22,26).trim(),icode:l[26],atom:"CA"})).filter(a => a.p.every(Number.isFinite));
  const mol = sdf?.split("\n") || [];
  const numAtoms = Number(mol[3]?.slice(0,3)) || 0;
  const ligand = mol.slice(4,4+numAtoms).map(l => ({p:xyz(l,0,10),elem:l.slice(31,34).trim()}));
  const numBonds = Number(mol[3]?.slice(3,6)) || 0;
  const bonds = mol.slice(4+numAtoms,4+numAtoms+numBonds).map(l =>
    [Number(l.slice(0,3))-1,Number(l.slice(3,6))-1]);
  if (!alpha.length && !ligand.length) {
    container.textContent = "No backbone coordinates available for the trace view.";
    return;
  }
  const plotted = [...alpha,...ligand];
  const centre = [0,1,2].map(i => plotted.reduce((sum,a) => sum+a.p[i],0)/plotted.length);
  let projected=[],down=null;
  const extent = Math.max(1,...plotted.map(a => Math.hypot(...a.p.map((x,i) => x-centre[i]))));
  const canvas = document.createElement("canvas");
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label","3D coordinate trace. Drag or use arrow keys to rotate. Press plus or minus to zoom.");
  const note = document.createElement("div");
  note.className = "trace-note";
  note.textContent = "Coordinate trace · drag to rotate";
  container.replaceChildren(canvas,note);
  const context = canvas.getContext("2d");
  let yaw = .65, pitch = -.38, zoom = 1, drag = null;
  function render() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    const dpi = Math.min(devicePixelRatio,2);
    canvas.width = w*dpi;
    canvas.height = h*dpi;
    context.scale(dpi,dpi);
    const scale = Math.min(w,h)*.43*zoom/extent;
    const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
    const project = point => {
      const [x,y,z] = point.map((value,i) => value-centre[i]);
      const depth = -x*sy+z*cy;
      return [w/2+scale*(x*cy+z*sy),h/2-scale*(y*cp-depth*sp),y*sp+depth*cp];
    };
    const edges = [];
    const put = (a,b,color,thickness) => edges.push({a,b,color,thickness,z:(a[2]+b[2])/2});
    const backbone = alpha.map(atom => project(atom.p));
    for (let i=1;i<alpha.length;i++) {
      const a=alpha[i-1], b=alpha[i];
      if (a.chain === b.chain && Math.hypot(...a.p.map((v,j) => v-b.p[j])) < 5) {
        put(backbone[i-1],backbone[i],"hsl("+ (175+110*i/alpha.length) +" 72% 65%)",2.8);
      }
    }
    const lig = ligand.map(atom => project(atom.p));
    projected = [...backbone,...lig];
    for (const [a,b] of bonds) if (lig[a] && lig[b]) put(lig[a],lig[b],"#e5c87d",3.5);
    edges.sort((a,b) => a.z-b.z);
    context.lineCap = "round";
    for (const edge of edges) {
      context.strokeStyle = edge.color;
      context.lineWidth = edge.thickness;
      context.beginPath();
      context.moveTo(edge.a[0],edge.a[1]);
      context.lineTo(edge.b[0],edge.b[1]);
      context.stroke();
    }
    for (const [i,point] of lig.entries()) {
      context.fillStyle = {O:"#ff9397",N:"#91b4ff",H:"#dde6fb"}[ligand[i].elem] || "#f0d883";
      context.beginPath();
      context.arc(point[0],point[1],ligand[i].elem === "H" ? 1.7 : 3,0,Math.PI*2);
      context.fill();
    }
  }
  const adjustZoom = factor => { zoom = Math.min(7,Math.max(.45,zoom*factor)); render(); };
  function nearest(e) {
    const rect=canvas.getBoundingClientRect();
    let best=-1, distance=13;
    projected.forEach(([x,y,z],i)=>{
      const d=Math.hypot(x-e.clientX+rect.left,y-e.clientY+rect.top);
      if (d<distance || (d===distance && z>projected[best]?.[2])) {best=i;distance=d;}
    });
    if(best<0)return null;
    const item=plotted[best], [x,y,z]=item.p;
    return {...item,x,y,z,atom: item.atom || item.elem+" "+(best-alpha.length+1)};
  }
  canvas.onpointerdown = e => { down=[e.clientX,e.clientY]; drag = [e.clientX,e.clientY]; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = e => {
    if (!drag) {atomReadout(container.id,nearest(e));return;}
    yaw += (e.clientX-drag[0])*.012;
    pitch += (e.clientY-drag[1])*.012;
    drag = [e.clientX,e.clientY];
    render();
  };
  canvas.onpointerup = e => {
    if(down && Math.hypot(e.clientX-down[0],e.clientY-down[1])<5) {
      const atom=nearest(e); if(atom)atomReadout(container.id,atom,true);
    }
    drag=null;down=null;
  };
  canvas.onpointercancel = () => {drag=null;down=null;};
  canvas.onpointerleave = () => atomReadout(container.id,null);
  canvas.addEventListener("wheel",e => { e.preventDefault(); adjustZoom(e.deltaY<0 ? 1.12 : .89); },{passive:false});
  canvas.onkeydown = e => {
    const turns = {ArrowLeft:[-.15,0],ArrowRight:[.15,0],ArrowUp:[0,-.15],ArrowDown:[0,.15]};
    if (turns[e.key]) {
      e.preventDefault();
      yaw += turns[e.key][0];
      pitch += turns[e.key][1];
      render();
    } else if (e.key === "+" || e.key === "-") { e.preventDefault(); adjustZoom(e.key === "+" ? 1.12 : .89); }
  };
  viewers.get(container.id)?.observer?.disconnect();
  const observer = new ResizeObserver(render);
  observer.observe(container);
  viewers.set(container.id,{observer});
  render();
}
function renderTarget() { if (state.pdb) viewer("target-view",state.pdb); }
function setPath(index) {
  for (const item of all("[data-step]")) item.setAttribute("aria-pressed",Number(item.dataset.step) === index);
  $("path-text").textContent = pathNotes[index];
}
$("pathway").onclick = e => { if (e.target.dataset.step) setPath(Number(e.target.dataset.step)); };
setPath(0);
targetChange();

$("carry").onclick = () => { location.hash = "screening"; };
$("mode-note").textContent = "Reference mode · View saved results or import a compatible JSON report. Loading a run resets analysis notes.";
function validateResult(r) {
  const text = (v,n) => typeof v === "string" && v.length > 0 && v.length <= n;
  const number = Number.isFinite;
  const vector = v => Array.isArray(v) && v.length === 3 && v.every(number);
  const pose = p => p && [p.affinity,p.rmsd_lb,p.rmsd_ub,p.clashes,p.minimum_distance].every(number) &&
    text(p.sdf,100000) && Array.isArray(p.contacts) && p.contacts.every(c => Array.isArray(c) && text(c[0],50) && number(c[1])) &&
    Array.isArray(p.hydrogen_bonds) && p.hydrogen_bonds.every(h => h && text(h.residue,50) &&
      text(h.protein_atom,20) && text(h.ligand_atom,20) && number(h.distance) && number(h.angle));
  const ligand = l => {
    const d = l?.descriptors;
    return d && text(l.name,150) && text(l.pdbqt,1000000) && text(d.smiles,10000) &&
      [d.mw,d.logp,d.donors,d.acceptors,d.tpsa,d.violations].every(number) && Array.isArray(d.pains) &&
      d.pains.every(a => text(a,200)) && Array.isArray(l.poses) && l.poses.length > 0 &&
      l.poses.length <= 20 && l.poses.every(pose);
  };
  if (r?.schema !== "phytosignal-v1" || r.provenance !== "local-vina-output" ||
      !text(r.engine,100) || !text(r.receptor,180) || !text(r.receptor_pdb,5000000) ||
      !text(r.receptor_pdbqt,5000000) || !vector(r.center) || !vector(r.size) ||
      !number(r.exhaustiveness) || !number(r.seed) || !Array.isArray(r.ligands) ||
      !r.ligands.length || r.ligands.length > 5 || !r.ligands.every(ligand)) {
    throw new Error("This file does not match the PhytoSignal Vina result format.");
  }
}
function currentLigand() { return state.result?.ligands[Number($("pose-ligand").value)]; }
function currentPose() { return currentLigand()?.poses[Number($("pose-index").value)]; }
function table(headers, rows) {
  return '<table><thead><tr>' + headers.map(h => "<th scope=\"col\">" + esc(h) + "</th>").join("") +
    "</tr></thead><tbody>" + rows.map(row => "<tr>" + row.map(cell => "<td>" + esc(cell) + "</td>").join("") + "</tr>").join("") + "</tbody></table>";
}
function setResult(result,source) {
  validateResult(result);
  state.result = result;
  state.source = source;
  state.admet = {};
  state.md = [];
  state.mdName = "";
  state.lead = -1;
  $("admet-note").value = "";
  $("novelty").value = "";
  $("literature-results").replaceChildren();
  $("md-file").value = "";
  $("md-chart").replaceChildren();
  msg("md-status","");
  $("screen-result").hidden = false;
  $("validation-data").hidden = false;
  $("validation-empty").hidden = true;
  msg("result-origin",source + " · " + result.engine + " · " + result.receptor);
  $("pose-ligand").replaceChildren(...result.ligands.map((l,i) => new Option(l.name,i)));
  const maximum = Math.max(1,...result.ligands.map(l => Math.abs(l.poses[0].affinity)));
  $("affinity-chart").innerHTML = result.ligands.map(l => {
    const score = l.poses[0].affinity;
    return '<div class="bar"><div class="bar-title"><b>' + esc(l.name) + "</b><span>" +
      score.toFixed(3) + ' kcal/mol</span></div><div class="bar-track"><i class="bar-fill" style="width:' +
      (100*Math.abs(score)/maximum) + '%"></i></div></div>';
  }).join("");
  $("lead").replaceChildren(new Option("Follow highest-ranked ligand","-1"),
    ...result.ligands.map((l,i) => new Option(l.name,i)));
  configureComparison();
  renderLigand();
  renderRanks();
}
async function loadReference(button) {
  button.disabled = true;
  const status = button.closest("#home") ? "home-status" : "result-origin";
  msg(status,"Loading reference Vina output…","busy");
  try {
    const data = await (await get("assets/reference-run.json")).json();
    setResult(data,"Bundled computational demonstration · quick search");
    if (status === "home-status") msg(status,"Reference Vina output loaded.");
    if (location.hash === "#screening") $("screen-result").scrollIntoView({behavior:"smooth"});
    else { location.hash = "screening"; requestAnimationFrame(() => $("screen-result").scrollIntoView()); }
  } catch (err) { msg(status,err.message,"error"); }
  finally { button.disabled = false; }
}
for (const button of all("[data-reference]")) button.onclick = () => loadReference(button);
$("import-run").onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const result = JSON.parse(await fileText(file,15*1024*1024));
    setResult(result,"User-imported Vina report · source not independently verified");
  } catch (err) { msg("result-origin",err.message,"error"); }
  finally { e.target.value = ""; }
};
function renderLigand() {
  const ligand = currentLigand();
  if (!ligand) return;
  const d = ligand.descriptors;
  $("properties").innerHTML = table(["Descriptor","Value","Lipinski threshold"],[
    ["Molecular weight",d.mw + " Da","≤ 500 Da"],["RDKit cLogP",d.logp,"≤ 5"],["H-bond donors",d.donors,"≤ 5"],
    ["H-bond acceptors",d.acceptors,"≤ 10"],["TPSA",d.tpsa + " Å²","—"],["Lipinski violations",d.violations,"—"],
    ["PAINS substructure alerts",d.pains.join(", ") || "None flagged","Screening alert"]]);
  $("pose-index").replaceChildren(...ligand.poses.map((p,i) => new Option("Pose " + (i+1) + " · " + p.affinity.toFixed(3) + " kcal/mol",i)));
  $("admet-note").value = state.admet[$("pose-ligand").value] || "";
  msg("admet-status","");
  const term = literatureTerm(ligand.name);
  $("literature-results").replaceChildren();
  $("pubmed").href = "https://pubmed.ncbi.nlm.nih.gov/?term=" + encodeURIComponent(term);
  renderPose();
}
function renderPose() {
  const p = currentPose();
  if (!p) return;
  viewer("pose-view",state.result.receptor_pdb,p.sdf);
  viewer("validation-view",state.result.receptor_pdb,p.sdf);
  renderGeometry();
}
$("pose-ligand").onchange = renderLigand;
$("pose-index").onchange = renderPose;
$("save-poses").onclick = () => download("vina-poses.pdbqt",currentLigand().pdbqt);
$("save-pose-sdf").onclick = () => download("selected-pose.sdf",currentPose().sdf);
$("save-receptor").onclick = () => download("prepared-receptor.pdbqt",state.result.receptor_pdbqt);
$("copy-smiles").onclick = async () => {
  const ligand = currentLigand();
  if (!ligand) { msg("admet-status","Load a run and choose a ligand first.","error"); return; }
  try {
    await navigator.clipboard.writeText(ligand.descriptors.smiles);
    msg("admet-status","SMILES copied for " + ligand.name + ".");
  } catch { msg("admet-status",ligand.descriptors.smiles); }
};
$("admet-note").oninput = () => {
  if (currentLigand()) state.admet[$("pose-ligand").value] = $("admet-note").value;
  else msg("admet-status","Load a run before entering ligand-specific evidence.","error");
};

function literatureTerm(name) {
  return '"' + name.replace(/["\\]/g," ") + '" AND (' +
    (state.result?.receptor.startsWith("4KIK") ? 'IKBKB OR "IKK beta" OR ' : '') +
    '"NF-kappa B" OR "macrophage inflammation")';
}
$("find-literature").onclick = async e => {
  const button = e.currentTarget;
  const result = state.result;
  const ligand = currentLigand();
  const name = ligand?.name || compounds.find(c => c.cid === state.cid).name;
  const term = literatureTerm(name);
  const output = $("literature-results");
  button.disabled = true;
  output.textContent = "Searching Europe PMC…";
  try {
    const url = new URL("https://www.ebi.ac.uk/europepmc/webservices/rest/search");
    url.search = new URLSearchParams({query:term+" AND SRC:MED",format:"json",pageSize:"5",sort:"FIRST_PDATE_D desc"});
    const data = await (await get(url)).json();
    if (result !== state.result || ligand !== currentLigand()) return;
    const articles = data.resultList?.result?.filter(item => /^\d+$/.test(item.pmid || "")) || [];
    const list = document.createElement("ol");
    for (const article of articles) {
      const item = document.createElement("li");
      const a = Object.assign(document.createElement("a"), {
        href:"https://pubmed.ncbi.nlm.nih.gov/"+article.pmid+"/",target:"_blank",rel:"noopener",
        textContent:article.title
      });
      item.append(a,document.createTextNode(" · "+(article.pubYear || "undated")+" · PMID "+article.pmid));
      list.append(item);
    }
    output.textContent = articles.length ? "Europe PMC results for "+name+". Check each paper for study design and target relevance."
      : "No PubMed-indexed articles returned by this query. Try the PubMed link to expand the search.";
    if (articles.length) output.append(list);
  } catch {
    output.textContent = "Europe PMC could not be reached. Use the PubMed link.";
  } finally { button.disabled = false; }
};
function renderGeometry() {
  const ligand = currentLigand();
  const pose = currentPose();
  if (!pose) return;
  $("geometry").innerHTML = "<h3>" + esc(ligand.name) + " · pose " + (Number($("pose-index").value)+1) +
    '</h3><div class="metrics"><span>' + pose.affinity + " kcal/mol</span><span>" + pose.contacts.length +
    " contact residues</span><span>" + pose.clashes + " clash pairs</span><span>Closest " +
    pose.minimum_distance + " Å</span></div><p>Vina RMSD bounds relative to top pose: " + pose.rmsd_lb + "–" + pose.rmsd_ub +
    " Å</p><p><b>Binding residues</b></p><div>" + (pose.contacts.map(c => '<span class="pill">' + esc(c[0]) +
    " · " + c[1] + " Å</span>").join("") || "No residues within 4 Å.") + "</div><p><b>Candidate hydrogen bonds</b></p>" +
    (pose.hydrogen_bonds.length ? table(["Protein","Ligand atom","D···A (Å)","Angle"],pose.hydrogen_bonds.map(h =>
      [h.residue + " " + h.protein_atom,h.ligand_atom,h.distance,h.angle + "°"])) : "<p>None met the geometry criteria.</p>");
}
function ranks() {
  const ligands = state.result.ligands;
  const scores = ligands.map(l => l.poses[0].affinity);
  const min = Math.min(...scores), max = Math.max(...scores);
  const weight = Number($("weight").value)/100;
  return ligands.map((l,i) => ({i,name:l.name,affinity:scores[i],violations:l.descriptors.violations,
     score:100*(weight*(max === min ? 1 : (max-scores[i])/(max-min)) +
        (1-weight)*(1-l.descriptors.violations/4))})).sort((a,b) => b.score-a.score || a.affinity-b.affinity || a.i-b.i);
}
function selectedLead(rows) { return rows.find(r => r.i === state.lead) || rows[0]; }
function renderRanks() {
  if (!state.result) return;
  const rows = ranks();
  $("weight-out").textContent = $("weight").value + "%";
  $("ranks").innerHTML = table(["Ligand","Vina","Violations","Score / 100"],
    rows.map(r => [r.name,r.affinity,r.violations,r.score.toFixed(1)]));
  $("lead-msg").textContent = selectedLead(rows).name + " is the current provisional lead. Score is relative to this run and depends on the selected weights.";
}
$("weight").oninput = renderRanks;
$("lead").onchange = () => { state.lead = Number($("lead").value); renderRanks(); };

function mdPlot(data) {
  const width = 500, height = 180;
  const maxY = Math.max(1,...data.map(row => row[1]));
  const first = data[0][0], span = data.at(-1)[0]-first;
  const path = data.map(([x,y]) => (45+435*(x-first)/span).toFixed(1) + "," + (144-120*y/maxY).toFixed(1)).join(" ");
  $("md-chart").innerHTML = '<svg role="img" aria-label="Imported RMSD over simulation time" viewBox="0 0 '+width+' '+height+'">' +
    '<path d="M45 15v129h435" stroke="#8a9cbc" fill="none"/><polyline points="' + path +
    '" fill="none" stroke="#6ee8d3" stroke-width="2"/><g fill="#b5c3da" font-size="12"><text x="2" y="18">Å</text>' +
    '<text x="2" y="30">' + maxY.toFixed(2) + '</text><text x="45" y="165">' + first +
    '</text><text x="475" y="165" text-anchor="end">' + data.at(-1)[0] + ' ps</text></g></svg>';
}
$("md-file").onchange = async e => {
  if (!e.target.files.length) return;
  try {
    const file = e.target.files[0];
    const data = (await fileText(file,1024*1024)).trim().split(/\r?\n/);
    if (data.shift().trim().toLowerCase() !== "time_ps,rmsd_angstrom" || data.length < 2 || data.length > 10000) {
      throw new Error("Use the specified CSV header and 2–10,000 measurements.");
    }
    const rows = data.map(line => line.split(",").map(n => n.trim() ? Number(n) : NaN));
    if (rows.some((row,i) => row.length !== 2 || row.some(v => !Number.isFinite(v) || v < 0) ||
        (i && row[0] <= rows[i-1][0]))) throw new Error("Use non-negative numeric values and strictly increasing times.");
    state.md = rows;
    state.mdName = file.name;
    mdPlot(rows);
    msg("md-status","User-supplied simulation series · " + file.name + " · " + rows.length + " points");
  } catch (err) { msg("md-status",err.message,"error"); }
};

function reportText() {
  const compound = compounds.find(c => c.cid === state.cid);
  const target = state.handoff?.target || targets[state.target].name;
  const sequence = (state.handoff ? state.handoff.sequence : state.fastaSource) || "None loaded";
  const lines = ["From Computation to Cell",
    "Phytochemical Control of NF-κB-Mediated Macrophage Inflammation", "",
    "Module 1 | Discovery", "Current discovery selection: " + compound.name + " · " + target,
    "Sequence provenance: " + sequence, "",
    "Module 2 | Screening"];
  const r = state.result;
  if (!r) lines.push("No docking run loaded.");
  else {
    lines.push(state.source, "Engine: " + r.engine, "Receptor: " + r.receptor,
      "Receptor PDBQT SHA-256: " + (r.receptor_sha256 || "Unavailable"),
      "Box centre and size (Å): " + r.center.join(", ") + " | " + r.size.join(", "),
      "Exhaustiveness: " + r.exhaustiveness + " · Seed: " + r.seed + " · UTC: " + (r.created_at || "Unavailable"));
    r.ligands.forEach((l,i) => {
      const d = l.descriptors;
      lines.push("", l.name + " | " + l.poses.length + " pose(s)", "MW " + d.mw + " Da · cLogP " + d.logp +
        " · HBD " + d.donors + " · HBA " + d.acceptors + " · TPSA " + d.tpsa + " Å² · Lipinski violations " + d.violations,
        "PAINS alerts: " + (d.pains.join(", ") || "none flagged"),
        "ADMET/toxicity: " + (state.admet[i] ? "User-recorded prediction evidence: " + state.admet[i] : "No prediction evidence recorded."));
      for (const [j,p] of l.poses.entries()) {
        lines.push("Pose " + (j+1) + ": " + p.affinity + " kcal/mol · RMSD bounds " + p.rmsd_lb + "/" + p.rmsd_ub +
          " Å · clash pairs " + p.clashes, "Residue contacts: " + (p.contacts.map(c => c[0] + " (" + c[1] + " Å)").join(", ") || "None"),
          "Candidate hydrogen bonds: " + (p.hydrogen_bonds.map(h => h.residue + " " + h.protein_atom +
          " / " + h.ligand_atom + " (" + h.distance + " Å, " + h.angle + "°)").join(", ") || "None"));
      }
    });
  }
  if (r && r.ligands.length > 1) lines.push("", "Selected comparison", $("compare-gap").textContent, $("compare-residues").textContent);
  lines.push("", "Module 3 | Validation and prioritization");
  if (r) {
    const rows = ranks();
    lines.push("Affinity weight: " + $("weight").value + "% · Lipinski weight: " + (100-Number($("weight").value)) + "%",
      "Ranking: " + rows.map(row => row.name + " (" + row.score.toFixed(1) + ")").join(", "),
      "Provisional lead: " + selectedLead(rows).name);
  }
  lines.push("Pathway relevance: IKKβ acts upstream of IκBα degradation in canonical NF-κB signaling.",
    "Literature and novelty notes: " + ($("novelty").value || "No evidence recorded."),
    "Structural stability: " + (state.md.length ? "User-supplied series " + state.mdName + ", " + state.md.length + " records, range " +
      state.md[0][0] + "–" + state.md.at(-1)[0] + " ps. " + "Final RMSD: " + state.md.at(-1)[1] + " Å."
      : "No simulation data supplied."), "",
    "Interpretation", "Vina scores and pose contacts are computational predictions. This report contains no cellular efficacy or experimental toxicity measurements.");
  return lines.join("\n");
}
function renderReport() {
  $("report-body").innerHTML = '<div class="report-text"></div>';
  $("report-body").firstChild.textContent = reportText();
  $("csv").disabled = !state.result;
  $("json").disabled = !state.result;
}
$("json").onclick = () => { if (state.result) download("phytosignal-vina-run.json",JSON.stringify(state.result),"application/json"); };
function csvCell(value) {
  let x = String(value ?? "");
  if (typeof value === "string" && /^[\s]*[=+\-@\t\r]/.test(x)) x = "'" + x;
  return '"' + x.replaceAll('"','""') + '"';
}
$("csv").onclick = () => {
  const r = state.result;
  if (!r) return;
  const rows = [["Provenance","Engine","Receptor","Box centre (A)","Box size (A)","Exhaustiveness","Seed","Ligand","Pose",
     "Vina (kcal/mol)","RMSD lower (A)","RMSD upper (A)","MW","LogP","HBD","HBA","TPSA","Lipinski violations","Contacts",
     "Candidate H-bonds","Clashes","Rank score","Selected lead","External prediction notes"]];
  const ranking = ranks();
  r.ligands.forEach((l,i) => l.poses.forEach((p,j) => {
    const d = l.descriptors;
    rows.push([state.source,r.engine,r.receptor,r.center.join(" "),r.size.join(" "),r.exhaustiveness,r.seed,l.name,j+1,
      p.affinity,p.rmsd_lb,p.rmsd_ub,d.mw,d.logp,d.donors,d.acceptors,d.tpsa,d.violations,
      p.contacts.map(c => c.join(" ")).join("; "),p.hydrogen_bonds.map(h => h.residue + " " + h.protein_atom +
      " / " + h.ligand_atom + " " + h.distance + " A " + h.angle + " deg").join("; "),p.clashes,
      ranking.find(row => row.i === i).score.toFixed(1),selectedLead(ranking).i === i ? "Yes" : "No",state.admet[i]]);
  }));
  download("phytosignal-analysis.csv","\ufeff"+rows.map(row => row.map(csvCell).join(",")).join("\r\n"),"text/csv;charset=utf-8");
};
$("pdf").onclick = () => {
  if (!window.jspdf) { window.print(); return; }
  const pdf = new jspdf.jsPDF();
  pdf.setFont("helvetica","normal").setFontSize(10);
  const text = reportText().replaceAll("κ","k").replaceAll("β","beta").replaceAll("α","alpha")
    .replaceAll("Å","A").replaceAll("–","-").replaceAll("²","^2");
  let y = 17;
  for (const line of pdf.splitTextToSize(text,180)) {
    if (y > 281) { pdf.addPage(); y = 17; }
    pdf.text(line,15,y);
    y += 5;
  }
  pdf.save("phytosignal-research-report.pdf");
};

function configureComparison() {
  const ligands = state.result.ligands;
  $("compare-panel").hidden = ligands.length < 2;
  if (ligands.length < 2) return;
  const indices = ligands.map((_,i) => i).sort((a,b) => ligands[a].poses[0].affinity - ligands[b].poses[0].affinity);
  for (const id of ["compare-a","compare-b"]) {
    $(id).replaceChildren(...indices.map(i => new Option(ligands[i].name,i)));
  }
  $("compare-a").value = indices[0];
  $("compare-b").value = indices[1];
  renderComparison();
}
function renderComparison(changed) {
  const a = $("compare-a"), b = $("compare-b");
  if (a.value === b.value) {
    const other = changed === b ? a : b;
    other.value = Array.from(other.options).find(option => option.value !== changed.value).value;
  }
  const left = state.result.ligands[Number(a.value)], right = state.result.ligands[Number(b.value)];
  const first = left.poses[0], second = right.poses[0];
  const gap = Math.abs(first.affinity-second.affinity);
  $("compare-gap").textContent = left.name + " and " + right.name + " differ by " + gap.toFixed(3) +
    " kcal/mol in top-pose Vina score. A score difference alone cannot establish a difference in biological activity.";
  $("compare-table").innerHTML = table(["Top-pose evidence",left.name,right.name],[
    ["Vina score (kcal/mol)",first.affinity.toFixed(3),second.affinity.toFixed(3)],
    ["Contact residues (≤ 4 Å)",first.contacts.length,second.contacts.length],
    ["Candidate hydrogen bonds",first.hydrogen_bonds.length,second.hydrogen_bonds.length],
    ["Heavy-atom clashes",first.clashes,second.clashes],
    ["Lipinski violations",left.descriptors.violations,right.descriptors.violations]]);
  const residues = new Set(second.contacts.map(c => c[0]));
  const common = first.contacts.map(c => c[0]).filter(name => residues.has(name));
  $("compare-residues").textContent = "Shared contact residues (" + common.length + "): " + (common.join(", ") || "None");
  $("inspect-a").textContent = "Inspect " + left.name + " pose";
  $("inspect-b").textContent = "Inspect " + right.name + " pose";
}
for (const side of ["a","b"]) {
  const select = $("compare-"+side);
  select.onchange = () => renderComparison(select);
  $("inspect-"+side).onclick = () => {
    $("pose-ligand").value = select.value;
    renderLigand();
    $("pose-view").focus();
    $("pose-view").scrollIntoView({block:"center"});
  };
}

