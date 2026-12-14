# PhytoSignal

An interactive exploration of curcumin, quercetin and EGCG in the context of NF-κB signalling and macrophage inflammation.

[Explore PhytoSignal](https://priyadharsini160-bit.github.io/PhytoSignal/) · [Reference results](assets/reference-run.json) · [IKKβ structure](https://www.rcsb.org/structure/4KIK)

## What can a docking score tell us?

The dashboard brings together protein structures, predicted binding poses and molecular properties. Its central question is whether the same compound stands out when the criteria for comparison change.

### Try the demo

1. Choose **Explore reference run** on the overview page. The demonstration contains 14 saved poses from AutoDock Vina 1.2.7.
2. In **Screening**, compare two compounds, inspect a pose and review the contact list.
3. In **Validation**, adjust the ranking weight. Record how the order changes and which assumptions affect your choice.
4. Open **Report** to review the findings and export a PDF or CSV.

**Discovery** also lets you explore target sequences and structures. Changing the selection there leaves the saved IKKβ results unchanged.

## Evidence and limitations

This GitHub Pages edition reads a saved calculation or a compatible PhytoSignal JSON file. New docking calculations require the separate local application. The quick reference run is for teaching. Neither its ranking nor its contact predictions establish binding, safety or anti-inflammatory activity in cells. The literature and validation sections help document evidence gaps.

## Sources and software

- UniProt sequences for human [IKKβ](https://www.uniprot.org/uniprotkb/O14920/entry) and [RELA](https://www.uniprot.org/uniprotkb/Q04206/entry)
- RCSB PDB [4KIK](https://www.rcsb.org/structure/4KIK) and [1VKX](https://www.rcsb.org/structure/1VKX). The latter provides a mouse structural reference alongside the human RELA sequence.
- PubChem records for [curcumin](https://pubchem.ncbi.nlm.nih.gov/compound/969516), [quercetin](https://pubchem.ncbi.nlm.nih.gov/compound/5280343) and [EGCG](https://pubchem.ncbi.nlm.nih.gov/compound/65064)
- HTML, CSS and JavaScript with [3Dmol.js](assets/3Dmol-LICENSE.txt) and [jsPDF](assets/jsPDF-LICENSE.txt)

## Run locally

Open the extracted folder in VS Code. In a Windows terminal with Python installed, run `py -m http.server 8000 --bind 127.0.0.1` and visit http://127.0.0.1:8000/. Use a web server so the browser can load the bundled data. Live database requests need internet access.
