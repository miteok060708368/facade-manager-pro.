/* FACADE MANAGER PRO — IndexedDB layer */
const DB_NAME = "facade-manager-pro";
const DB_VERSION = 2;
const STORES = ["projects","workers","worklogs","payments","crews","attendance","settings","backups"];
const DB = {
  conn:null,
  async open(){
    if(this.conn) return this.conn;
    this.conn = await new Promise((resolve,reject)=>{
      const req=indexedDB.open(DB_NAME,DB_VERSION);
      req.onupgradeneeded=()=>{
        const db=req.result;
        for(const s of STORES) if(!db.objectStoreNames.contains(s)){
          const store=db.createObjectStore(s,{keyPath:"id"});
          store.createIndex("date","date",{unique:false});
        }
      };
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
    return this.conn;
  },
  async all(store){
    const db=await this.open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(store,"readonly"),req=tx.objectStore(store).getAll();
      req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error);
    });
  },
  async get(store,id){
    const db=await this.open();
    return new Promise((resolve,reject)=>{
      const req=db.transaction(store,"readonly").objectStore(store).get(id);
      req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error);
    });
  },
  async put(store,obj){
    const db=await this.open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(store,"readwrite");
      tx.objectStore(store).put({...obj,updatedAt:new Date().toISOString()});
      tx.oncomplete=()=>resolve(obj);tx.onerror=()=>reject(tx.error);
    });
  },
  async remove(store,id){
    const db=await this.open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(store,"readwrite");tx.objectStore(store).delete(id);
      tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);
    });
  },
  async replaceAll(data){
    const db=await this.open();
    const names=STORES.filter(s=>Array.isArray(data[s]));
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(names,"readwrite");
      names.forEach(s=>{const st=tx.objectStore(s);st.clear();data[s].forEach(v=>st.put(v));});
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
    });
  },
  async snapshot(){
    const data={schemaVersion:2,app:"FACADE MANAGER PRO",exportedAt:new Date().toISOString()};
    for(const s of STORES.filter(x=>x!=="backups")) data[s]=await this.all(s);
    return data;
  },
  async autoBackup(){
    try{
      const data=await this.snapshot();
      const record={id:"auto-"+new Date().toISOString(),date:new Date().toISOString(),data};
      await this.put("backups",record);
      const backups=(await this.all("backups")).sort((a,b)=>b.date.localeCompare(a.date));
      for(const old of backups.slice(20)) await this.remove("backups",old.id);
    }catch(e){console.warn("Auto backup:",e);}
  }
};