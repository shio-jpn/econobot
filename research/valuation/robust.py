import sys
sys.argv=["x","obs.pkl"]
exec(open("analyze.py").read().split('print("n", len(O))')[0])
def band(p): return 2 if p>=80 else 1 if p>=60 else 0 if p>=40 else -1 if p>=20 else -2
def combo(o, add):
    sw=sum(w for _,w in o["parts"].values()); ss=sum(sc*w for sc,w in o["parts"].values())
    for k,w in add.items():
        p=o.get("p",{}).get(k)
        if p is not None: ss+=band(p)*w; sw+=w
    return ss/sw if sw>=3 else None
for name,flt in (("us",lambda o:o["mkt"]=="us"),("jp",lambda o:o["mkt"]=="jp"),("~2025-03",lambda o:o["date"]<"2025-04"),("2025-04~",lambda o:o["date"]>="2025-04")):
    row=[]
    for add in ({}, {"opa":1,"accr":1}, {"opa":1}, {"accr":1}):
        xs=[o for o in O if flt(o) and "ex60" in o and combo(o,add) is not None]
        row.append(f"{list(add) or 'now'} {B.spearman([combo(o,add) for o in xs],[o['ex60'] for o in xs])}")
    print(name, len(xs), " | ".join(row))
# value trap: cheap by trend
for lab in ("割安","やや割安"):
    for tr,f in (("200日線の上",lambda o:o["f"]["d200"] is not None and o["f"]["d200"]>0),("200日線の下",lambda o:o["f"]["d200"] is not None and o["f"]["d200"]<=0)):
        g=[o["ex60"] for o in O if o["label"]==lab and "ex60" in o and f(o)]
        print(lab,tr,len(g),round(sum(g)/len(g),2) if g else None)
for lab in ("割安","やや割安","妥当","やや割高","割高"):
    for nm,f in (("利益の質 良",lambda o:o.get("p",{}).get("accr",50)>=60),("利益の質 悪",lambda o:o.get("p",{}).get("accr",50)<40)):
        g=[o["ex60"] for o in O if o["label"]==lab and "ex60" in o and f(o)]
        print(lab,nm,len(g),round(sum(g)/len(g),2) if g else None)
