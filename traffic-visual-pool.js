/** Only graphics handles are pooled; authoritative positions and behavior never enter the pool. */
export class TrafficVisualPool {
 constructor({dispose=()=>{},reset=()=>{},maxTotal=96,maxPerKey=16}={}){this.free=new Map();this.count=0;this.disposeHandle=dispose;this.resetHandle=reset;this.maxTotal=maxTotal;this.maxPerKey=maxPerKey;this.hits=0;this.misses=0;}
 take(key){const list=this.free.get(key),value=list?.pop();if(value){if(!list.length)this.free.delete(key);this.count--;this.hits++;return value}this.misses++;return null;}
 put(key,handle){if(!handle)return;if(this.count>=this.maxTotal){this.disposeHandle(handle);return;}this.resetHandle(handle);let list=this.free.get(key);if(!list){list=[];this.free.set(key,list)}if(this.count>=this.maxTotal||list.length>=this.maxPerKey){this.disposeHandle(handle);return}list.push(handle);this.count++;}
 clear(){for(const list of this.free.values())for(const handle of list)this.disposeHandle(handle);this.free.clear();this.count=0;}
 stats(){return {pooled:this.count,hits:this.hits,misses:this.misses,keys:this.free.size};}
}
export function visualTier(distance,previous=null,scale=1){const n=distance/scale;if(previous==='high'&&n<42)return 'high';if(previous==='medium'&&n>29&&n<112)return 'medium';if(previous==='low'&&n>90)return 'low';return n<35?'high':n<100?'medium':'low';}
