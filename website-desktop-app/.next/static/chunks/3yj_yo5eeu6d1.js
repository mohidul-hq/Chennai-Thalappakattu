(globalThis.TURBOPACK||(globalThis.TURBOPACK=[])).push(["object"==typeof document?document.currentScript:void 0,38750,(t,e,i)=>{e.exports=function(){return"function"==typeof Promise&&Promise.prototype&&Promise.prototype.then}},87201,(t,e,i)=>{let r,n=[0,26,44,70,100,134,172,196,242,292,346,404,466,532,581,655,733,815,901,991,1085,1156,1258,1364,1474,1588,1706,1828,1921,2051,2185,2323,2465,2611,2761,2876,3034,3196,3362,3532,3706];i.getSymbolSize=function(t){if(!t)throw Error('"version" cannot be null or undefined');if(t<1||t>40)throw Error('"version" should be in range from 1 to 40');return 4*t+17},i.getSymbolTotalCodewords=function(t){return n[t]},i.getBCHDigit=function(t){let e=0;for(;0!==t;)e++,t>>>=1;return e},i.setToSJISFunction=function(t){if("function"!=typeof t)throw Error('"toSJISFunc" is not a valid function.');r=t},i.isKanjiModeEnabled=function(){return void 0!==r},i.toSJIS=function(t){return r(t)}},73133,(t,e,i)=>{i.L={bit:1},i.M={bit:0},i.Q={bit:3},i.H={bit:2},i.isValid=function(t){return t&&void 0!==t.bit&&t.bit>=0&&t.bit<4},i.from=function(t,e){if(i.isValid(t))return t;try{if("string"!=typeof t)throw Error("Param is not a string");switch(t.toLowerCase()){case"l":case"low":return i.L;case"m":case"medium":return i.M;case"q":case"quartile":return i.Q;case"h":case"high":return i.H;default:throw Error("Unknown EC Level: "+t)}}catch(t){return e}}},73666,(t,e,i)=>{function r(){this.buffer=[],this.length=0}r.prototype={get:function(t){let e=Math.floor(t/8);return(this.buffer[e]>>>7-t%8&1)==1},put:function(t,e){for(let i=0;i<e;i++)this.putBit((t>>>e-i-1&1)==1)},getLengthInBits:function(){return this.length},putBit:function(t){let e=Math.floor(this.length/8);this.buffer.length<=e&&this.buffer.push(0),t&&(this.buffer[e]|=128>>>this.length%8),this.length++}},e.exports=r},11421,(t,e,i)=>{function r(t){if(!t||t<1)throw Error("BitMatrix size must be defined and greater than 0");this.size=t,this.data=new Uint8Array(t*t),this.reservedBit=new Uint8Array(t*t)}r.prototype.set=function(t,e,i,r){let n=t*this.size+e;this.data[n]=i,r&&(this.reservedBit[n]=!0)},r.prototype.get=function(t,e){return this.data[t*this.size+e]},r.prototype.xor=function(t,e,i){this.data[t*this.size+e]^=i},r.prototype.isReserved=function(t,e){return this.reservedBit[t*this.size+e]},e.exports=r},20637,(t,e,i)=>{let r=t.r(87201).getSymbolSize;i.getRowColCoords=function(t){if(1===t)return[];let e=Math.floor(t/7)+2,i=r(t),n=145===i?26:2*Math.ceil((i-13)/(2*e-2)),o=[i-7];for(let t=1;t<e-1;t++)o[t]=o[t-1]-n;return o.push(6),o.reverse()},i.getPositions=function(t){let e=[],r=i.getRowColCoords(t),n=r.length;for(let t=0;t<n;t++)for(let i=0;i<n;i++)(0!==t||0!==i)&&(0!==t||i!==n-1)&&(t!==n-1||0!==i)&&e.push([r[t],r[i]]);return e}},14002,(t,e,i)=>{let r=t.r(87201).getSymbolSize;i.getPositions=function(t){let e=r(t);return[[0,0],[e-7,0],[0,e-7]]}},37692,(t,e,i)=>{i.Patterns={PATTERN000:0,PATTERN001:1,PATTERN010:2,PATTERN011:3,PATTERN100:4,PATTERN101:5,PATTERN110:6,PATTERN111:7};i.isValid=function(t){return null!=t&&""!==t&&!isNaN(t)&&t>=0&&t<=7},i.from=function(t){return i.isValid(t)?parseInt(t,10):void 0},i.getPenaltyN1=function(t){let e=t.size,i=0,r=0,n=0,o=null,a=null;for(let s=0;s<e;s++){r=n=0,o=a=null;for(let l=0;l<e;l++){let e=t.get(s,l);e===o?r++:(r>=5&&(i+=3+(r-5)),o=e,r=1),(e=t.get(l,s))===a?n++:(n>=5&&(i+=3+(n-5)),a=e,n=1)}r>=5&&(i+=3+(r-5)),n>=5&&(i+=3+(n-5))}return i},i.getPenaltyN2=function(t){let e=t.size,i=0;for(let r=0;r<e-1;r++)for(let n=0;n<e-1;n++){let e=t.get(r,n)+t.get(r,n+1)+t.get(r+1,n)+t.get(r+1,n+1);(4===e||0===e)&&i++}return 3*i},i.getPenaltyN3=function(t){let e=t.size,i=0,r=0,n=0;for(let o=0;o<e;o++){r=n=0;for(let a=0;a<e;a++)r=r<<1&2047|t.get(o,a),a>=10&&(1488===r||93===r)&&i++,n=n<<1&2047|t.get(a,o),a>=10&&(1488===n||93===n)&&i++}return 40*i},i.getPenaltyN4=function(t){let e=0,i=t.data.length;for(let r=0;r<i;r++)e+=t.data[r];return 10*Math.abs(Math.ceil(100*e/i/5)-10)},i.applyMask=function(t,e){let r=e.size;for(let n=0;n<r;n++)for(let o=0;o<r;o++)e.isReserved(o,n)||e.xor(o,n,function(t,e,r){switch(t){case i.Patterns.PATTERN000:return(e+r)%2==0;case i.Patterns.PATTERN001:return e%2==0;case i.Patterns.PATTERN010:return r%3==0;case i.Patterns.PATTERN011:return(e+r)%3==0;case i.Patterns.PATTERN100:return(Math.floor(e/2)+Math.floor(r/3))%2==0;case i.Patterns.PATTERN101:return e*r%2+e*r%3==0;case i.Patterns.PATTERN110:return(e*r%2+e*r%3)%2==0;case i.Patterns.PATTERN111:return(e*r%3+(e+r)%2)%2==0;default:throw Error("bad maskPattern:"+t)}}(t,o,n))},i.getBestMask=function(t,e){let r=Object.keys(i.Patterns).length,n=0,o=1/0;for(let a=0;a<r;a++){e(a),i.applyMask(a,t);let r=i.getPenaltyN1(t)+i.getPenaltyN2(t)+i.getPenaltyN3(t)+i.getPenaltyN4(t);i.applyMask(a,t),r<o&&(o=r,n=a)}return n}},48125,(t,e,i)=>{let r=t.r(73133),n=[1,1,1,1,1,1,1,1,1,1,2,2,1,2,2,4,1,2,4,4,2,4,4,4,2,4,6,5,2,4,6,6,2,5,8,8,4,5,8,8,4,5,8,11,4,8,10,11,4,9,12,16,4,9,16,16,6,10,12,18,6,10,17,16,6,11,16,19,6,13,18,21,7,14,21,25,8,16,20,25,8,17,23,25,9,17,23,34,9,18,25,30,10,20,27,32,12,21,29,35,12,23,34,37,12,25,34,40,13,26,35,42,14,28,38,45,15,29,40,48,16,31,43,51,17,33,45,54,18,35,48,57,19,37,51,60,19,38,53,63,20,40,56,66,21,43,59,70,22,45,62,74,24,47,65,77,25,49,68,81],o=[7,10,13,17,10,16,22,28,15,26,36,44,20,36,52,64,26,48,72,88,36,64,96,112,40,72,108,130,48,88,132,156,60,110,160,192,72,130,192,224,80,150,224,264,96,176,260,308,104,198,288,352,120,216,320,384,132,240,360,432,144,280,408,480,168,308,448,532,180,338,504,588,196,364,546,650,224,416,600,700,224,442,644,750,252,476,690,816,270,504,750,900,300,560,810,960,312,588,870,1050,336,644,952,1110,360,700,1020,1200,390,728,1050,1260,420,784,1140,1350,450,812,1200,1440,480,868,1290,1530,510,924,1350,1620,540,980,1440,1710,570,1036,1530,1800,570,1064,1590,1890,600,1120,1680,1980,630,1204,1770,2100,660,1260,1860,2220,720,1316,1950,2310,750,1372,2040,2430];i.getBlocksCount=function(t,e){switch(e){case r.L:return n[(t-1)*4+0];case r.M:return n[(t-1)*4+1];case r.Q:return n[(t-1)*4+2];case r.H:return n[(t-1)*4+3];default:return}},i.getTotalCodewordsCount=function(t,e){switch(e){case r.L:return o[(t-1)*4+0];case r.M:return o[(t-1)*4+1];case r.Q:return o[(t-1)*4+2];case r.H:return o[(t-1)*4+3];default:return}}},54232,(t,e,i)=>{let r=new Uint8Array(512),n=new Uint8Array(256),o=1;for(let t=0;t<255;t++)r[t]=o,n[o]=t,256&(o<<=1)&&(o^=285);for(let t=255;t<512;t++)r[t]=r[t-255];i.log=function(t){if(t<1)throw Error("log("+t+")");return n[t]},i.exp=function(t){return r[t]},i.mul=function(t,e){return 0===t||0===e?0:r[n[t]+n[e]]}},50677,(t,e,i)=>{let r=t.r(54232);i.mul=function(t,e){let i=new Uint8Array(t.length+e.length-1);for(let n=0;n<t.length;n++)for(let o=0;o<e.length;o++)i[n+o]^=r.mul(t[n],e[o]);return i},i.mod=function(t,e){let i=new Uint8Array(t);for(;i.length-e.length>=0;){let t=i[0];for(let n=0;n<e.length;n++)i[n]^=r.mul(e[n],t);let n=0;for(;n<i.length&&0===i[n];)n++;i=i.slice(n)}return i},i.generateECPolynomial=function(t){let e=new Uint8Array([1]);for(let n=0;n<t;n++)e=i.mul(e,new Uint8Array([1,r.exp(n)]));return e}},62458,(t,e,i)=>{let r=t.r(50677);function n(t){this.genPoly=void 0,this.degree=t,this.degree&&this.initialize(this.degree)}n.prototype.initialize=function(t){this.degree=t,this.genPoly=r.generateECPolynomial(this.degree)},n.prototype.encode=function(t){if(!this.genPoly)throw Error("Encoder not initialized");let e=new Uint8Array(t.length+this.degree);e.set(t);let i=r.mod(e,this.genPoly),n=this.degree-i.length;if(n>0){let t=new Uint8Array(this.degree);return t.set(i,n),t}return i},e.exports=n},67483,(t,e,i)=>{i.isValid=function(t){return!isNaN(t)&&t>=1&&t<=40}},96592,(t,e,i)=>{let r="[0-9]+",n="(?:[u3000-u303F]|[u3040-u309F]|[u30A0-u30FF]|[uFF00-uFFEF]|[u4E00-u9FAF]|[u2605-u2606]|[u2190-u2195]|u203B|[u2010u2015u2018u2019u2025u2026u201Cu201Du2225u2260]|[u0391-u0451]|[u00A7u00A8u00B1u00B4u00D7u00F7])+",o="(?:(?![A-Z0-9 $%*+\\-./:]|"+(n=n.replace(/u/g,"\\u"))+")(?:.|[\r\n]))+";i.KANJI=RegExp(n,"g"),i.BYTE_KANJI=RegExp("[^A-Z0-9 $%*+\\-./:]+","g"),i.BYTE=RegExp(o,"g"),i.NUMERIC=RegExp(r,"g"),i.ALPHANUMERIC=RegExp("[A-Z $%*+\\-./:]+","g");let a=RegExp("^"+n+"$"),s=RegExp("^"+r+"$"),l=RegExp("^[A-Z0-9 $%*+\\-./:]+$");i.testKanji=function(t){return a.test(t)},i.testNumeric=function(t){return s.test(t)},i.testAlphanumeric=function(t){return l.test(t)}},50882,(t,e,i)=>{let r=t.r(67483),n=t.r(96592);i.NUMERIC={id:"Numeric",bit:1,ccBits:[10,12,14]},i.ALPHANUMERIC={id:"Alphanumeric",bit:2,ccBits:[9,11,13]},i.BYTE={id:"Byte",bit:4,ccBits:[8,16,16]},i.KANJI={id:"Kanji",bit:8,ccBits:[8,10,12]},i.MIXED={bit:-1},i.getCharCountIndicator=function(t,e){if(!t.ccBits)throw Error("Invalid mode: "+t);if(!r.isValid(e))throw Error("Invalid version: "+e);return e>=1&&e<10?t.ccBits[0]:e<27?t.ccBits[1]:t.ccBits[2]},i.getBestModeForData=function(t){return n.testNumeric(t)?i.NUMERIC:n.testAlphanumeric(t)?i.ALPHANUMERIC:n.testKanji(t)?i.KANJI:i.BYTE},i.toString=function(t){if(t&&t.id)return t.id;throw Error("Invalid mode")},i.isValid=function(t){return t&&t.bit&&t.ccBits},i.from=function(t,e){if(i.isValid(t))return t;try{if("string"!=typeof t)throw Error("Param is not a string");switch(t.toLowerCase()){case"numeric":return i.NUMERIC;case"alphanumeric":return i.ALPHANUMERIC;case"kanji":return i.KANJI;case"byte":return i.BYTE;default:throw Error("Unknown mode: "+t)}}catch(t){return e}}},93547,(t,e,i)=>{let r=t.r(87201),n=t.r(48125),o=t.r(73133),a=t.r(50882),s=t.r(67483),l=r.getBCHDigit(7973);function d(t,e){return a.getCharCountIndicator(t,e)+4}i.from=function(t,e){return s.isValid(t)?parseInt(t,10):e},i.getCapacity=function(t,e,i){if(!s.isValid(t))throw Error("Invalid QR Code version");void 0===i&&(i=a.BYTE);let o=(r.getSymbolTotalCodewords(t)-n.getTotalCodewordsCount(t,e))*8;if(i===a.MIXED)return o;let l=o-d(i,t);switch(i){case a.NUMERIC:return Math.floor(l/10*3);case a.ALPHANUMERIC:return Math.floor(l/11*2);case a.KANJI:return Math.floor(l/13);case a.BYTE:default:return Math.floor(l/8)}},i.getBestVersionForData=function(t,e){let r,n=o.from(e,o.M);if(Array.isArray(t)){if(t.length>1){for(let e=1;e<=40;e++)if(function(t,e){let i=0;return t.forEach(function(t){let r=d(t.mode,e);i+=r+t.getBitsLength()}),i}(t,e)<=i.getCapacity(e,n,a.MIXED))return e;return}if(0===t.length)return 1;r=t[0]}else r=t;return function(t,e,r){for(let n=1;n<=40;n++)if(e<=i.getCapacity(n,r,t))return n}(r.mode,r.getLength(),n)},i.getEncodedBits=function(t){if(!s.isValid(t)||t<7)throw Error("Invalid QR Code version");let e=t<<12;for(;r.getBCHDigit(e)-l>=0;)e^=7973<<r.getBCHDigit(e)-l;return t<<12|e}},57655,(t,e,i)=>{let r=t.r(87201),n=r.getBCHDigit(1335);i.getEncodedBits=function(t,e){let i=t.bit<<3|e,o=i<<10;for(;r.getBCHDigit(o)-n>=0;)o^=1335<<r.getBCHDigit(o)-n;return(i<<10|o)^21522}},94097,(t,e,i)=>{let r=t.r(50882);function n(t){this.mode=r.NUMERIC,this.data=t.toString()}n.getBitsLength=function(t){return 10*Math.floor(t/3)+(t%3?t%3*3+1:0)},n.prototype.getLength=function(){return this.data.length},n.prototype.getBitsLength=function(){return n.getBitsLength(this.data.length)},n.prototype.write=function(t){let e,i;for(e=0;e+3<=this.data.length;e+=3)i=parseInt(this.data.substr(e,3),10),t.put(i,10);let r=this.data.length-e;r>0&&(i=parseInt(this.data.substr(e),10),t.put(i,3*r+1))},e.exports=n},12553,(t,e,i)=>{let r=t.r(50882),n=["0","1","2","3","4","5","6","7","8","9","A","B","C","D","E","F","G","H","I","J","K","L","M","N","O","P","Q","R","S","T","U","V","W","X","Y","Z"," ","$","%","*","+","-",".","/",":"];function o(t){this.mode=r.ALPHANUMERIC,this.data=t}o.getBitsLength=function(t){return 11*Math.floor(t/2)+t%2*6},o.prototype.getLength=function(){return this.data.length},o.prototype.getBitsLength=function(){return o.getBitsLength(this.data.length)},o.prototype.write=function(t){let e;for(e=0;e+2<=this.data.length;e+=2){let i=45*n.indexOf(this.data[e]);i+=n.indexOf(this.data[e+1]),t.put(i,11)}this.data.length%2&&t.put(n.indexOf(this.data[e]),6)},e.exports=o},82257,(t,e,i)=>{let r=t.r(50882);function n(t){this.mode=r.BYTE,"string"==typeof t?this.data=new TextEncoder().encode(t):this.data=new Uint8Array(t)}n.getBitsLength=function(t){return 8*t},n.prototype.getLength=function(){return this.data.length},n.prototype.getBitsLength=function(){return n.getBitsLength(this.data.length)},n.prototype.write=function(t){for(let e=0,i=this.data.length;e<i;e++)t.put(this.data[e],8)},e.exports=n},22644,(t,e,i)=>{let r=t.r(50882),n=t.r(87201);function o(t){this.mode=r.KANJI,this.data=t}o.getBitsLength=function(t){return 13*t},o.prototype.getLength=function(){return this.data.length},o.prototype.getBitsLength=function(){return o.getBitsLength(this.data.length)},o.prototype.write=function(t){let e;for(e=0;e<this.data.length;e++){let i=n.toSJIS(this.data[e]);if(i>=33088&&i<=40956)i-=33088;else if(i>=57408&&i<=60351)i-=49472;else throw Error("Invalid SJIS character: "+this.data[e]+"\nMake sure your charset is UTF-8");i=(i>>>8&255)*192+(255&i),t.put(i,13)}},e.exports=o},45953,(t,e,i)=>{"use strict";var r={single_source_shortest_paths:function(t,e,i){var n,o,a,s,l,d,u,p={},c={};c[e]=0;var h=r.PriorityQueue.make();for(h.push(e,0);!h.empty();)for(a in o=(n=h.pop()).value,s=n.cost,l=t[o]||{})l.hasOwnProperty(a)&&(d=s+l[a],u=c[a],(void 0===c[a]||u>d)&&(c[a]=d,h.push(a,d),p[a]=o));if(void 0!==i&&void 0===c[i])throw Error(["Could not find a path from ",e," to ",i,"."].join(""));return p},extract_shortest_path_from_predecessor_list:function(t,e){for(var i=[],r=e;r;)i.push(r),t[r],r=t[r];return i.reverse(),i},find_path:function(t,e,i){var n=r.single_source_shortest_paths(t,e,i);return r.extract_shortest_path_from_predecessor_list(n,i)},PriorityQueue:{make:function(t){var e,i=r.PriorityQueue,n={};for(e in t=t||{},i)i.hasOwnProperty(e)&&(n[e]=i[e]);return n.queue=[],n.sorter=t.sorter||i.default_sorter,n},default_sorter:function(t,e){return t.cost-e.cost},push:function(t,e){this.queue.push({value:t,cost:e}),this.queue.sort(this.sorter)},pop:function(){return this.queue.shift()},empty:function(){return 0===this.queue.length}}};e.exports=r},97930,(t,e,i)=>{let r=t.r(50882),n=t.r(94097),o=t.r(12553),a=t.r(82257),s=t.r(22644),l=t.r(96592),d=t.r(87201),u=t.r(45953);function p(t){return unescape(encodeURIComponent(t)).length}function c(t,e,i){let r,n=[];for(;null!==(r=t.exec(i));)n.push({data:r[0],index:r.index,mode:e,length:r[0].length});return n}function h(t){let e,i,n=c(l.NUMERIC,r.NUMERIC,t),o=c(l.ALPHANUMERIC,r.ALPHANUMERIC,t);return d.isKanjiModeEnabled()?(e=c(l.BYTE,r.BYTE,t),i=c(l.KANJI,r.KANJI,t)):(e=c(l.BYTE_KANJI,r.BYTE,t),i=[]),n.concat(o,e,i).sort(function(t,e){return t.index-e.index}).map(function(t){return{data:t.data,mode:t.mode,length:t.length}})}function m(t,e){switch(e){case r.NUMERIC:return n.getBitsLength(t);case r.ALPHANUMERIC:return o.getBitsLength(t);case r.KANJI:return s.getBitsLength(t);case r.BYTE:return a.getBitsLength(t)}}function f(t,e){let i,l=r.getBestModeForData(t);if((i=r.from(e,l))!==r.BYTE&&i.bit<l.bit)throw Error('"'+t+'" cannot be encoded with mode '+r.toString(i)+".\n Suggested mode is: "+r.toString(l));switch(i===r.KANJI&&!d.isKanjiModeEnabled()&&(i=r.BYTE),i){case r.NUMERIC:return new n(t);case r.ALPHANUMERIC:return new o(t);case r.KANJI:return new s(t);case r.BYTE:return new a(t)}}i.fromArray=function(t){return t.reduce(function(t,e){return"string"==typeof e?t.push(f(e,null)):e.data&&t.push(f(e.data,e.mode)),t},[])},i.fromString=function(t,e){let n=function(t,e){let i={},n={start:{}},o=["start"];for(let a=0;a<t.length;a++){let s=t[a],l=[];for(let t=0;t<s.length;t++){let d=s[t],u=""+a+t;l.push(u),i[u]={node:d,lastCount:0},n[u]={};for(let t=0;t<o.length;t++){let a=o[t];i[a]&&i[a].node.mode===d.mode?(n[a][u]=m(i[a].lastCount+d.length,d.mode)-m(i[a].lastCount,d.mode),i[a].lastCount+=d.length):(i[a]&&(i[a].lastCount=d.length),n[a][u]=m(d.length,d.mode)+4+r.getCharCountIndicator(d.mode,e))}}o=l}for(let t=0;t<o.length;t++)n[o[t]].end=0;return{map:n,table:i}}(function(t){let e=[];for(let i=0;i<t.length;i++){let n=t[i];switch(n.mode){case r.NUMERIC:e.push([n,{data:n.data,mode:r.ALPHANUMERIC,length:n.length},{data:n.data,mode:r.BYTE,length:n.length}]);break;case r.ALPHANUMERIC:e.push([n,{data:n.data,mode:r.BYTE,length:n.length}]);break;case r.KANJI:e.push([n,{data:n.data,mode:r.BYTE,length:p(n.data)}]);break;case r.BYTE:e.push([{data:n.data,mode:r.BYTE,length:p(n.data)}])}}return e}(h(t,d.isKanjiModeEnabled())),e),o=u.find_path(n.map,"start","end"),a=[];for(let t=1;t<o.length-1;t++)a.push(n.table[o[t]].node);return i.fromArray(a.reduce(function(t,e){let i=t.length-1>=0?t[t.length-1]:null;return i&&i.mode===e.mode?t[t.length-1].data+=e.data:t.push(e),t},[]))},i.rawSplit=function(t){return i.fromArray(h(t,d.isKanjiModeEnabled()))}},30671,(t,e,i)=>{let r=t.r(87201),n=t.r(73133),o=t.r(73666),a=t.r(11421),s=t.r(20637),l=t.r(14002),d=t.r(37692),u=t.r(48125),p=t.r(62458),c=t.r(93547),h=t.r(57655),m=t.r(50882),f=t.r(97930);function g(t,e,i){let r,n,o=t.size,a=h.getEncodedBits(e,i);for(r=0;r<15;r++)n=(a>>r&1)==1,r<6?t.set(r,8,n,!0):r<8?t.set(r+1,8,n,!0):t.set(o-15+r,8,n,!0),r<8?t.set(8,o-r-1,n,!0):r<9?t.set(8,15-r-1+1,n,!0):t.set(8,15-r-1,n,!0);t.set(o-8,8,1,!0)}i.create=function(t,e){let i,h;if(void 0===t||""===t)throw Error("No input text");let b=n.M;return void 0!==e&&(b=n.from(e.errorCorrectionLevel,n.M),i=c.from(e.version),h=d.from(e.maskPattern),e.toSJISFunc&&r.setToSJISFunction(e.toSJISFunc)),function(t,e,i,n){let h;if(Array.isArray(t))h=f.fromArray(t);else if("string"==typeof t){let r=e;if(!r){let e=f.rawSplit(t);r=c.getBestVersionForData(e,i)}h=f.fromString(t,r||40)}else throw Error("Invalid data");let b=c.getBestVersionForData(h,i);if(!b)throw Error("The amount of data is too big to be stored in a QR Code");if(e){if(e<b)throw Error("\nThe chosen QR Code version cannot contain this amount of data.\nMinimum version required to store current data is: "+b+".\n")}else e=b;let w=function(t,e,i){let n=new o;i.forEach(function(e){n.put(e.mode.bit,4),n.put(e.getLength(),m.getCharCountIndicator(e.mode,t)),e.write(n)});let a=(r.getSymbolTotalCodewords(t)-u.getTotalCodewordsCount(t,e))*8;for(n.getLengthInBits()+4<=a&&n.put(0,4);n.getLengthInBits()%8!=0;)n.putBit(0);let s=(a-n.getLengthInBits())/8;for(let t=0;t<s;t++)n.put(t%2?17:236,8);return function(t,e,i){let n,o,a=r.getSymbolTotalCodewords(e),s=a-u.getTotalCodewordsCount(e,i),l=u.getBlocksCount(e,i),d=a%l,c=l-d,h=Math.floor(a/l),m=Math.floor(s/l),f=m+1,g=h-m,b=new p(g),w=0,y=Array(l),x=Array(l),v=0,N=new Uint8Array(t.buffer);for(let t=0;t<l;t++){let e=t<c?m:f;y[t]=N.slice(w,w+e),x[t]=b.encode(y[t]),w+=e,v=Math.max(v,e)}let P=new Uint8Array(a),E=0;for(n=0;n<v;n++)for(o=0;o<l;o++)n<y[o].length&&(P[E++]=y[o][n]);for(n=0;n<g;n++)for(o=0;o<l;o++)P[E++]=x[o][n];return P}(n,t,e)}(e,i,h),y=new a(r.getSymbolSize(e));!function(t,e){let i=t.size,r=l.getPositions(e);for(let e=0;e<r.length;e++){let n=r[e][0],o=r[e][1];for(let e=-1;e<=7;e++)if(!(n+e<=-1)&&!(i<=n+e))for(let r=-1;r<=7;r++)o+r<=-1||i<=o+r||(e>=0&&e<=6&&(0===r||6===r)||r>=0&&r<=6&&(0===e||6===e)||e>=2&&e<=4&&r>=2&&r<=4?t.set(n+e,o+r,!0,!0):t.set(n+e,o+r,!1,!0))}}(y,e);let x=y.size;for(let t=8;t<x-8;t++){let e=t%2==0;y.set(t,6,e,!0),y.set(6,t,e,!0)}return!function(t,e){let i=s.getPositions(e);for(let e=0;e<i.length;e++){let r=i[e][0],n=i[e][1];for(let e=-2;e<=2;e++)for(let i=-2;i<=2;i++)-2===e||2===e||-2===i||2===i||0===e&&0===i?t.set(r+e,n+i,!0,!0):t.set(r+e,n+i,!1,!0)}}(y,e),g(y,i,0),e>=7&&function(t,e){let i,r,n,o=t.size,a=c.getEncodedBits(e);for(let e=0;e<18;e++)i=Math.floor(e/3),r=e%3+o-8-3,n=(a>>e&1)==1,t.set(i,r,n,!0),t.set(r,i,n,!0)}(y,e),!function(t,e){let i=t.size,r=-1,n=i-1,o=7,a=0;for(let s=i-1;s>0;s-=2)for(6===s&&s--;;){for(let i=0;i<2;i++)if(!t.isReserved(n,s-i)){let r=!1;a<e.length&&(r=(e[a]>>>o&1)==1),t.set(n,s-i,r),-1==--o&&(a++,o=7)}if((n+=r)<0||i<=n){n-=r,r=-r;break}}}(y,w),isNaN(n)&&(n=d.getBestMask(y,g.bind(null,y,i))),d.applyMask(n,y),g(y,i,n),{modules:y,version:e,errorCorrectionLevel:i,maskPattern:n,segments:h}}(t,i,b,h)}},25950,(t,e,i)=>{function r(t){if("number"==typeof t&&(t=t.toString()),"string"!=typeof t)throw Error("Color should be defined as hex string");let e=t.slice().replace("#","").split("");if(e.length<3||5===e.length||e.length>8)throw Error("Invalid hex color: "+t);(3===e.length||4===e.length)&&(e=Array.prototype.concat.apply([],e.map(function(t){return[t,t]}))),6===e.length&&e.push("F","F");let i=parseInt(e.join(""),16);return{r:i>>24&255,g:i>>16&255,b:i>>8&255,a:255&i,hex:"#"+e.slice(0,6).join("")}}i.getOptions=function(t){t||(t={}),t.color||(t.color={});let e=void 0===t.margin||null===t.margin||t.margin<0?4:t.margin,i=t.width&&t.width>=21?t.width:void 0,n=t.scale||4;return{width:i,scale:i?4:n,margin:e,color:{dark:r(t.color.dark||"#000000ff"),light:r(t.color.light||"#ffffffff")},type:t.type,rendererOpts:t.rendererOpts||{}}},i.getScale=function(t,e){return e.width&&e.width>=t+2*e.margin?e.width/(t+2*e.margin):e.scale},i.getImageWidth=function(t,e){let r=i.getScale(t,e);return Math.floor((t+2*e.margin)*r)},i.qrToImageData=function(t,e,r){let n=e.modules.size,o=e.modules.data,a=i.getScale(n,r),s=Math.floor((n+2*r.margin)*a),l=r.margin*a,d=[r.color.light,r.color.dark];for(let e=0;e<s;e++)for(let i=0;i<s;i++){let u=(e*s+i)*4,p=r.color.light;e>=l&&i>=l&&e<s-l&&i<s-l&&(p=d[+!!o[Math.floor((e-l)/a)*n+Math.floor((i-l)/a)]]),t[u++]=p.r,t[u++]=p.g,t[u++]=p.b,t[u]=p.a}}},63037,(t,e,i)=>{let r=t.r(25950);i.render=function(t,e,i){var n;let o=i,a=e;void 0!==o||e&&e.getContext||(o=e,e=void 0),e||(a=function(){try{return document.createElement("canvas")}catch(t){throw Error("You need to specify a canvas element")}}()),o=r.getOptions(o);let s=r.getImageWidth(t.modules.size,o),l=a.getContext("2d"),d=l.createImageData(s,s);return r.qrToImageData(d.data,t,o),n=a,l.clearRect(0,0,n.width,n.height),n.style||(n.style={}),n.height=s,n.width=s,n.style.height=s+"px",n.style.width=s+"px",l.putImageData(d,0,0),a},i.renderToDataURL=function(t,e,r){let n=r;void 0!==n||e&&e.getContext||(n=e,e=void 0),n||(n={});let o=i.render(t,e,n),a=n.type||"image/png",s=n.rendererOpts||{};return o.toDataURL(a,s.quality)}},10891,(t,e,i)=>{let r=t.r(25950);function n(t,e){let i=t.a/255,r=e+'="'+t.hex+'"';return i<1?r+" "+e+'-opacity="'+i.toFixed(2).slice(1)+'"':r}function o(t,e,i){let r=t+e;return void 0!==i&&(r+=" "+i),r}i.render=function(t,e,i){let a=r.getOptions(e),s=t.modules.size,l=t.modules.data,d=s+2*a.margin,u=a.color.light.a?"<path "+n(a.color.light,"fill")+' d="M0 0h'+d+"v"+d+'H0z"/>':"",p="<path "+n(a.color.dark,"stroke")+' d="'+function(t,e,i){let r="",n=0,a=!1,s=0;for(let l=0;l<t.length;l++){let d=Math.floor(l%e),u=Math.floor(l/e);d||a||(a=!0),t[l]?(s++,l>0&&d>0&&t[l-1]||(r+=a?o("M",d+i,.5+u+i):o("m",n,0),n=0,a=!1),d+1<e&&t[l+1]||(r+=o("h",s),s=0)):n++}return r}(l,s,a.margin)+'"/>',c='<svg xmlns="http://www.w3.org/2000/svg" '+(a.width?'width="'+a.width+'" height="'+a.width+'" ':"")+('viewBox="0 0 '+d+" ")+d+'" shape-rendering="crispEdges">'+u+p+"</svg>\n";return"function"==typeof i&&i(null,c),c}},73134,(t,e,i)=>{let r=t.r(38750),n=t.r(30671),o=t.r(63037),a=t.r(10891);function s(t,e,i,o,a){let s=[].slice.call(arguments,1),l=s.length,d="function"==typeof s[l-1];if(!d&&!r())throw Error("Callback required as last argument");if(d){if(l<2)throw Error("Too few arguments provided");2===l?(a=i,i=e,e=o=void 0):3===l&&(e.getContext&&void 0===a?(a=o,o=void 0):(a=o,o=i,i=e,e=void 0))}else{if(l<1)throw Error("Too few arguments provided");return 1===l?(i=e,e=o=void 0):2!==l||e.getContext||(o=i,i=e,e=void 0),new Promise(function(r,a){try{let a=n.create(i,o);r(t(a,e,o))}catch(t){a(t)}})}try{let r=n.create(i,o);a(null,t(r,e,o))}catch(t){a(t)}}i.create=n.create,i.toCanvas=s.bind(null,o.render),i.toDataURL=s.bind(null,o.renderToDataURL),i.toString=s.bind(null,function(t,e,i){return a.render(t,i)})},34319,44252,32936,51705,12651,53222,14523,t=>{"use strict";t.s(["AUTO_BILL_TIMING_OPTIONS",0,[{value:0,label:"Insta",desc:"Instant (0m)"},{value:1,label:"1m",desc:"1 minute"},{value:3,label:"3m",desc:"3 minutes"},{value:5,label:"5m",desc:"5 minutes"},{value:7,label:"7m",desc:"7 minutes"},{value:10,label:"10m",desc:"10 minutes"},{value:15,label:"15m",desc:"15 minutes"},{value:20,label:"20m",desc:"20 minutes"},{value:25,label:"25m",desc:"25 minutes"},{value:30,label:"30m",desc:"30 minutes"}]],44252);let e="hotel_pos_printer_config",i={paperWidth:"80mm",engine:"universal",windowsPrinterName:"",kitchenPrinterName:"",tandoorPrinterName:"",frontDeskPrinterName:"",kitchenPrinterEnabled:!0,tandoorPrinterEnabled:!0,frontDeskPrinterEnabled:!0,autoCut:!0,openCashDrawer:!0,autoPrintKot:!1,autoPrintTandoor:!1,autoPrintFrontDesk:!0,frontDeskPrintMode:"bill_only",autoBillDelayMinutes:0,upiId:"",gstin:"",fssai:"",headerMessage:"",footerMessage:"Thank you for dining with us! Visit again."};function r(t){try{let r=localStorage.getItem(e)||localStorage.getItem("shifa_hotel_printer_config");if(!r){let r={...i,...t};return t&&Object.keys(t).length>0&&localStorage.setItem(e,JSON.stringify(r)),r}let n=JSON.parse(r);return{...i,...t,...n}}catch{return{...i,...t}}}let n="hotel_pos_auto_printed_ids",o="hotel_pos_auto_printed_kot_batches";function a(e,i=1){if(e)try{let r=localStorage.getItem(o),n=new Set(r?JSON.parse(r):[]),a=[`${e}_initial`,`${e}_b${i}`,e,`${e}-b${i}`];a.forEach(t=>n.add(t));let s=Array.from(n).slice(-300);localStorage.setItem(o,JSON.stringify(s));let l=(Date.now()+864e5).toString();if(a.forEach(t=>{localStorage.setItem(`hotel_pos_print_lock_kot_${t}`,l)}),"BroadcastChannel"in window){let t=new BroadcastChannel("hotel_pos_auto_print");t.postMessage({type:"KOT_PRINTED",orderId:e,batchNumber:i,timestamp:Date.now()}),t.close()}t.A(66230).then(({recordOrderPrint:t})=>{t(e,"kot").catch(()=>{})}).catch(()=>{})}catch{}}function s(e,i=1){if(e)try{let r=localStorage.getItem(n),o=new Set(r?JSON.parse(r):[]),a=[e,`${e}_r${i}`];a.forEach(t=>o.add(t));let s=Array.from(o).slice(-300);localStorage.setItem(n,JSON.stringify(s));let l=(Date.now()+864e5).toString();if(a.forEach(t=>{localStorage.setItem(`hotel_pos_print_lock_bill_${t}`,l)}),"BroadcastChannel"in window){let t=new BroadcastChannel("hotel_pos_auto_print");t.postMessage({type:"BILL_PRINTED",orderId:e,roundNumber:i,timestamp:Date.now()}),t.close()}t.A(66230).then(({recordOrderPrint:t})=>{t(e,"bill").catch(()=>{})}).catch(()=>{})}catch{}}async function l(t,e,i){let r=window.electronAPI||null,n=function(t,e){let i=0x811c9dc5;for(let t=0;t<e.length;t+=1)i^=e.charCodeAt(t),i=Math.imul(i,0x1000193);return`print:${t}:${(i>>>0).toString(16)}:${e.length}`}(t,e);if(!r){let t=await i();return{...t,queueState:t.success?"Confirmed":"Failed"}}let o=Date.now();await r.sqliteEnqueuePrint({jobId:`PRINT-${o}-${n.slice(-8)}`,station:t,idempotencyKey:n,payloadJson:e}),await r.sqliteMarkPrint(n,"Dispatched");try{let t=await i(),e=t.success?"Confirmed":"Failed";return await r.sqliteMarkPrint(n,e,t.success?void 0:t.message||"Print dispatch failed"),{...t,queueState:e}}catch(e){let t=e instanceof Error?e.message:"Print dispatch exception";return await r.sqliteMarkPrint(n,"DispatchedUncertain",t),{success:!1,message:t,queueState:"DispatchedUncertain"}}}t.s(["LS_AUTO_PRINTED_BILL_KEY",0,n,"LS_AUTO_PRINTED_KOT_KEY",0,o,"getStoredPrinterConfig",0,r,"isBillPrinted",0,function(t,e=1,i){if(i&&(i.billPrintCount&&i.billPrintCount>0||i.printCount&&i.printCount>0||i.billPrinted))return!0;if(!t)return!1;try{let i=localStorage.getItem(n);if(!i)return!1;let r=new Set(JSON.parse(i));return r.has(t)||r.has(`${t}_r${e}`)}catch{return!1}},"isKotBatchPrinted",0,function(t,e=1,i){if(i&&(i.kotPrintCount&&i.kotPrintCount>0||i.kotPrinted))return!0;if(!t)return!1;try{let i=localStorage.getItem(o);if(!i)return!1;let r=new Set(JSON.parse(i));return r.has(`${t}_initial`)||r.has(`${t}_b${e}`)||r.has(t)||r.has(`${t}-b${e}`)}catch{return!1}},"markBillAsPrinted",0,s,"markKotBatchAsPrinted",0,a,"saveStoredPrinterConfig",0,function(t){try{let i={...r(),...t};localStorage.setItem(e,JSON.stringify(i)),window.dispatchEvent(new CustomEvent("hotel_pos_printer_config_changed",{detail:i}));try{if("BroadcastChannel"in window){let t=new BroadcastChannel("hotel_pos_auto_print");t.postMessage({type:"CONFIG_CHANGED",config:i,timestamp:Date.now()}),t.close()}}catch{}return i}catch{return i}},"syncStoredPrinterConfig",0,function(t){if(!t)return i;try{let i=r(),n=t.printer||{},o={...i,upiId:void 0!==n.upiId?String(n.upiId||"").trim():i.upiId||"",paperWidth:n.paperWidth||i.paperWidth||"80mm",footerMessage:void 0!==n.footerMessage?String(n.footerMessage||""):i.footerMessage||"Thank you for dining with us! Visit again.",gstin:void 0!==t.gstin||void 0!==n.gstin?String(t.gstin??n.gstin??"").trim():i.gstin||"",fssai:void 0!==t.fssai||void 0!==n.fssai?String(t.fssai??n.fssai??"").trim():i.fssai||"",autoPrintKot:n.autoPrintKot??i.autoPrintKot??!1,autoPrintFrontDesk:n.autoPrintFrontDesk??i.autoPrintFrontDesk??!1,frontDeskPrintMode:n.frontDeskPrintMode||i.frontDeskPrintMode||"kot_and_bill",autoBillDelayMinutes:void 0!==n.autoBillDelayMinutes?Number(n.autoBillDelayMinutes):i.autoBillDelayMinutes??0,kitchenPrinterName:void 0!==n.kitchenPrinterName?n.kitchenPrinterName:i.kitchenPrinterName??i.windowsPrinterName??"",frontDeskPrinterName:void 0!==n.frontDeskPrinterName?n.frontDeskPrinterName:i.frontDeskPrinterName??i.windowsPrinterName??"",windowsPrinterName:void 0!==n.windowsPrinterName?n.windowsPrinterName:i.windowsPrinterName};return localStorage.setItem(e,JSON.stringify(o)),o}catch{return i}}],32936);class d{static printHtml(t,e="80mm",i,n="FrontDesk"){return new Promise(async o=>{try{document.querySelectorAll(".thermal-print-temp-frame").forEach(t=>t.remove())}catch{}let a="u">typeof navigator&&/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent),s=`
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Receipt Print</title>
          ${window.location?.origin?`<base href="${window.location.origin}/">`:""}
          <style>
            @page {
              size: ${"58mm"===e?"58mm":"80mm"} auto;
              margin: 0;
            }
            @media print {
              html, body {
                margin: 0 !important;
                padding: 0 !important;
                background: #ffffff !important;
                color: #000000 !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
                -webkit-font-smoothing: none !important;
                font-smooth: never !important;
                text-rendering: optimizeSpeed !important;
              }
              * {
                color: #000000 !important;
                border-color: #000000 !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
                -webkit-font-smoothing: none !important;
                font-smooth: never !important;
              }
              img {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
                image-rendering: -webkit-optimize-contrast !important;
                image-rendering: crisp-edges !important;
                image-rendering: pixelated !important;
              }
              .no-print {
                display: none !important;
              }
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
              font-size: ${"58mm"===e?"10px":"11px"};
              font-weight: 700;
              line-height: 1.25;
              color: #000000;
              background: #ffffff;
              width: ${"58mm"===e?"48mm":"72mm"};
              margin: 0 auto;
              padding: 1mm 2mm 1mm 1.5mm;
              box-sizing: border-box;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
              -webkit-font-smoothing: antialiased;
              font-variant-numeric: tabular-nums;
            }
            * {
              box-sizing: border-box;
            }
            .center { text-align: center; }
            .left { text-align: left; }
            .right { text-align: right; }
            .bold { font-weight: 800; }
            .double-size {
              font-size: ${"58mm"===e?"15px":"18px"};
              font-weight: 900;
              letter-spacing: 0.5px;
            }
            .divider-dash {
              border-top: 1px solid #000000;
              margin: 3px 0;
            }
            .divider-double {
              border-top: 1.5px solid #000000;
              border-bottom: 1.5px solid #000000;
              height: 2px;
              margin: 3px 0;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              table-layout: fixed;
            }
            th, td {
              padding: 2px 0;
              vertical-align: middle;
            }
            .qr-container {
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              margin: 6px auto;
              text-align: center;
              border: none !important;
              padding: 0 !important;
            }
            .qr-container img {
              image-rendering: -webkit-optimize-contrast;
              image-rendering: crisp-edges;
              image-rendering: pixelated;
              width: ${"58mm"===e?"112px":"136px"};
              height: ${"58mm"===e?"112px":"136px"};
              display: block;
              margin: 0 auto;
              border: none !important;
              outline: none !important;
              box-shadow: none !important;
            }
          </style>
        </head>
        <body>
          ${t}
        </body>
        </html>
      `;if(window.electronAPI?.printHtml)try{let t=r(),a=void 0!==i&&i.trim()?i.trim():t.windowsPrinterName||"",d=await l(n,s,()=>window.electronAPI.printHtml(s,{paperWidth:e,deviceName:a}));o(!!d.success);return}catch(t){console.warn("Electron native silent print error, falling back to browser print:",t)}let d=document.createElement("iframe");d.className="thermal-print-temp-frame",a?(d.style.position="fixed",d.style.top="0",d.style.left="0",d.style.width="100vw",d.style.height="100vh",d.style.zIndex="99999",d.style.border="0",d.style.backgroundColor="#ffffff"):(d.style.position="fixed",d.style.left="-9999px",d.style.top="-9999px",d.style.width="350px",d.style.height="500px",d.style.border="0",d.style.opacity="0",d.style.pointerEvents="none"),document.body.appendChild(d);let u=()=>{try{d.parentNode&&d.parentNode.removeChild(d)}catch{}},p=d.contentWindow?.document||d.contentDocument;if(!p){u(),o(!1);return}p.open(),p.write(s),p.close();let c=!1,h=async()=>{if(!c){c=!0;try{let t=Array.from(p.images||[]);t.length>0&&await Promise.all(t.map(t=>t.complete&&t.naturalWidth>0?Promise.resolve():"decode"in t&&"function"==typeof t.decode?t.decode().catch(()=>{}):new Promise(e=>{t.onload=()=>e(),t.onerror=()=>e(),setTimeout(e,600)}))),await new Promise(t=>setTimeout(t,40));let e=d.contentWindow;if(e){let t=!1,i=()=>{t||(t=!0,setTimeout(u,400),o(!0))};e.addEventListener("afterprint",i,{once:!0}),e.focus(),e.print(),setTimeout(()=>{t||i()},1200)}else u(),o(!1)}catch(t){console.error("Universal print execution error:",t),u(),o(!1)}}};d.contentDocument?.readyState==="complete"?h():(d.contentWindow&&(d.contentWindow.onload=()=>{h()}),setTimeout(h,120))})}}class u{width;constructor(t="80mm"){this.width="58mm"===t?32:48}divider(t="-"){return t.repeat(this.width)}center(t){let e=this.sanitize(t);if(e.length>=this.width)return e.slice(0,this.width);let i=Math.floor((this.width-e.length)/2),r=this.width-e.length-i;return" ".repeat(i)+e+" ".repeat(r)}left(t){return this.sanitize(t).padEnd(this.width," ").slice(0,this.width)}leftRight(t,e){let i=this.sanitize(t),r=this.sanitize(e),n=this.width-i.length-r.length;if(n<=0){let t=Math.max(0,this.width-r.length-1);return i.slice(0,t)+" "+r}return i+" ".repeat(n)+r}formatItemRow(t,e,i,r){let n=[],o=this.sanitize(t),a=`${e}x`,s=void 0!==r?r.toFixed(2):"",l=void 0!==i?i.toFixed(2):"";if(32===this.width){for(let t of this.wrapText(o,32))n.push(t.padEnd(this.width," "));let t=l.padStart(10," "),e=a.padStart(8," "),i=s.padStart(14," ");n.push(`${t}${e}${i}`)}else{let t=this.wrapText(o,25),e=t[0].padEnd(25," "),i=l.padStart(8," "),r=a.padStart(5," "),d=s.padStart(10," ");n.push(`${e}${i}${r}${d}`);for(let e=1;e<t.length;e++)n.push(t[e].padEnd(this.width," "))}return n}formatKOTItemRow(t,e,i){let r=[],n=this.sanitize(t),o=`[ ${e}x ]`,a=this.width-8,s=this.wrapText(n,a),l=o.padStart(8," "),d=(s[0]||"").padEnd(a," ");r.push(`${l} ${d}`.slice(0,this.width));for(let t=1;t<s.length;t++)r.push(`         ${s[t]}`.slice(0,this.width));if(i){let t=`* Note: ${this.sanitize(i)}`;for(let e of this.wrapText(t,this.width-9))r.push(`         ${e}`)}return r}wrapText(t,e){if(t.length<=e)return[t];let i=t.split(" "),r=[],n="";for(let t of i)if((n+(n?" ":"")+t).length<=e)n+=(n?" ":"")+t;else if(n&&r.push(n),t.length>e){for(let i=0;i<t.length;i+=e)r.push(t.slice(i,i+e));n=""}else n=t;return n&&r.push(n),r.length>0?r:[""]}sanitize(t){return t?t.replace(/₹/g,"Rs.").replace(/[\u2018\u2019]/g,"'").replace(/[\u201C\u201D]/g,'"').replace(/[\u2013\u2014]/g,"-").replace(/[^\x20-\x7E\n]/g,""):""}}function p(t,e){let i=0===t.taxAmount||0===t.taxRatePercent&&(void 0===t.taxAmount||null===t.taxAmount),r=Number(t.discountAmount||0),n=e.reduce((t,e)=>{let r=Number(e.price)||0;return t+Math.round((i?r:Math.round(r/1.05*100)/100)*e.quantity*100)/100},0),o=e.reduce((t,e)=>t+(Number(e.price)||0)*e.quantity,0),a=Math.max(0,o-r),s=void 0!==t.packingCharge&&null!==t.packingCharge?Number(t.packingCharge):(String(t.tableNumber||"").toLowerCase().includes("takeaway")||"Takeaway"===t.orderType)&&a>500?Math.round(.05*a*100)/100:0,l=Math.max(0,Math.round((o-r+s)*100)/100),d=void 0!==t.totalAmount&&null!==t.totalAmount&&Number(t.totalAmount)>0?Number(t.totalAmount):l,u=void 0!==t.subtotal&&null!==t.subtotal&&Number(t.subtotal)>0&&Number(t.subtotal)<=d&&!i?Number(t.subtotal):i?l:Math.round(100*n)/100,p=Math.max(0,u-r),c=i?0:Math.max(0,Math.round((d-p-s)*100)/100);return{isTaxExempt:i,subtotal:u,discount:r,packingCharge:s,taxableAmount:p,taxAmount:c,finalGrandTotal:d,roundOff:void 0!==t.roundOff&&null!==t.roundOff?Number(t.roundOff):0}}function c(t){let e=!!String(t.gstin||"").trim(),i=Number(t.taxAmount||0)>0,r=e&&i?"TAX INVOICE":"BILL";return t.isDuplicate?`*** DUPLICATE ${r} ***`:r}t.s(["TextFormatter",0,u,"calculateBillAmounts",0,p,"resolveBillDocumentTitle",0,c],51705);class h{buffer=[];formatter;config;constructor(t){this.config=t,this.formatter=new u(t.paperWidth)}init(){return this.buffer.push(27,64),this}align(t){return this.buffer.push(27,97,"center"===t?1:2*("right"===t)),this}bold(t){return this.buffer.push(27,69,+!!t),this}doubleSize(t){return this.buffer.push(29,33,17*!!t),this}doubleHeight(t){return this.buffer.push(29,33,+!!t),this}feed(t=1){return this.buffer.push(27,100,t),this}cut(t=!1){return this.buffer.push(29,86,t?65:66,0),this}openCashDrawer(){return this.buffer.push(27,112,0,25,250),this}text(t){let e=this.formatter.sanitize(t);for(let t=0;t<e.length;t++)this.buffer.push(e.charCodeAt(t));return this}line(t=""){return this.text(t),this.buffer.push(10),this}qrCode(t,e=6){if(!t)return this;this.buffer.push(29,40,107,4,0,49,65,50,0),this.buffer.push(29,40,107,3,0,49,67,Math.min(16,Math.max(1,e))),this.buffer.push(29,40,107,3,0,49,69,49);let i=t.length+3,r=Math.floor(i/256);this.buffer.push(29,40,107,i%256,r,49,80,48);for(let e=0;e<t.length;e++)this.buffer.push(t.charCodeAt(e));return this.buffer.push(29,40,107,3,0,49,81,48),this}getBytes(){return new Uint8Array(this.buffer)}buildKOT(t,e=!1){if(this.buffer=[],this.init(),this.align("center"),t.isCatchUp||t.elapsedMinutes&&t.elapsedMinutes>=3){let e=t.elapsedMinutes||Math.max(1,Math.round((Date.now()-t.timestamp)/6e4));this.bold(!0).doubleHeight(!0),this.line("*** OFFLINE CATCH-UP TICKET ***"),this.doubleHeight(!1),this.line("*** ORDER PLACED "+e+"M AGO ***"),this.line("*** VERIFY BEFORE COOKING ***"),this.line(this.formatter.divider("=")),this.bold(!1)}e&&this.bold(!0).line("*** DUPLICATE KOT ***").bold(!1);let i="RUNNING"===t.type||t.batchNumber>1||!!t.isAddon;if(this.bold(!0).doubleHeight(!0),i?this.line(`*** ADD-ON KOT #${t.batchNumber} ***`):"CANCEL"===t.type?this.line("*** CANCELLED KOT ***"):this.line("KITCHEN TICKET #"+t.batchNumber),this.doubleHeight(!1).bold(!1),i&&(this.bold(!0).line(`* MERGED INTO ORDER: ${t.orderId} *`).bold(!1),this.line(`* NEW ITEMS ONLY - TABLE ${t.tableNumber} *`)),this.line(this.formatter.divider("=")),this.align("left"),this.line(this.formatter.leftRight(`Order ID: ${t.orderId}${i?` (R#${t.batchNumber})`:""}`,new Date(t.timestamp).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}))),(t.waiterName||t.customerName)&&(t.waiterName&&t.customerName?this.line(this.formatter.leftRight(`Waiter: ${t.waiterName}`,`Guest: ${t.customerName}`)):t.waiterName?this.line(`Waiter: ${t.waiterName}`):this.line(`Guest: ${t.customerName}`)),this.align("center"),this.doubleHeight(!0).bold(!0),t.tokenNumber){let e=String(t.tokenNumber).startsWith("#")?t.tokenNumber:`#${t.tokenNumber}`;this.line(`TOKEN: ${e}`),t.tableNumber&&t.tableNumber.toLowerCase().includes("table")&&(this.doubleHeight(!1).bold(!0),this.line(`*** ${t.tableNumber.toUpperCase()} ***`),this.doubleHeight(!0).bold(!0))}else this.line(`TABLE: ${t.tableNumber}`);for(let e of(this.doubleHeight(!1).bold(!1),t.customerName&&!t.tokenNumber&&(this.bold(!0),this.line(`GUEST: ${t.customerName.toUpperCase()}`),this.bold(!1)),this.line(this.formatter.divider("-")),this.align("left"),this.bold(!0),this.line(this.formatter.leftRight(i?" QTY  ADD-ON ITEM":" QTY  ITEM","NOTES")),this.bold(!1),this.line(this.formatter.divider("-")),t.items)){this.bold(!0);let t=!e.notes||e.notes.includes("Grand Opening")||e.notes.includes("Buy 2 Get 1")||e.notes.includes("FREE PROMO")?void 0:e.notes,i=e.isCombo||e.comboItems&&e.comboItems.length>0?`[COMBO] ${e.name}`:e.name;for(let r of this.formatter.formatKOTItemRow(i,e.quantity,t))this.line(r);if(e.comboItems&&e.comboItems.length>0)for(let t of e.comboItems){let i=(Number(t.quantity)||1)*e.quantity,r=`   + ${i}x ${t.name}${t.portion?` (${t.portion})`:""}`;for(let t of this.formatter.wrapText(this.formatter.sanitize(r),this.formatter.width))this.line(t)}this.bold(!1)}return this.line(this.formatter.divider("=")),this.align("center"),this.line(i?`Add-on Items: ${t.items.reduce((t,e)=>t+e.quantity,0)}`:`Total Items: ${t.items.reduce((t,e)=>t+e.quantity,0)}`),this.feed(2),this.config.autoCut&&this.cut(),this.getBytes()}buildCustomerBill(t,e,i=!1){this.buffer=[],this.init(),this.config.openCashDrawer&&"Cash"===t.paymentMode&&this.openCashDrawer();let r=[...t.items||[]].filter(t=>!t.isVoided);if(t.promotion&&Number(t.promotion.freeQuantity)>0&&!r.some(t=>t.isPromoFree||String(t.name||"").includes("(FREE PROMO)")))if(Array.isArray(t.promotion.items)&&t.promotion.items.length>0)for(let e of t.promotion.items)e.freeQuantity>0&&r.push({id:e.eligibleItemId,name:`${e.eligibleItemName} (FREE PROMO)`,price:0,quantity:Number(e.freeQuantity),isPromoFree:!0,notes:"Grand Opening Offer: Buy 2 Get 1 Free"});else r.push({id:t.promotion.eligibleItemId||10,name:`${t.promotion.eligibleItemName||"Chicken Dum Biryani"} (FREE PROMO)`,price:0,quantity:Number(t.promotion.freeQuantity),isPromoFree:!0,notes:"Grand Opening Offer: Buy 2 Get 1 Free"});let n=new Map;for(let t of r){let e=`${void 0!==t.id?t.id:""}_${(t.name||"").toLowerCase().trim()}_${t.price}`,i=n.get(e);i?(i.quantity+=Number(t.quantity)||1,t.isPromoFree&&(i.isPromoFree=!0),t.isCombo&&(i.isCombo=!0)):n.set(e,{id:t.id,name:t.name,quantity:Number(t.quantity)||1,price:Number(t.price)||0,isPromoFree:!!t.isPromoFree,isCombo:!!t.isCombo,originalPrice:t.originalPrice,savingsAmount:t.savingsAmount,comboItems:t.comboItems})}let o=Array.from(n.values()),a=o.reduce((t,e)=>t+e.quantity,0),s=o.reduce((t,e)=>t+(e.savingsAmount?e.savingsAmount*e.quantity:0),0),{isTaxExempt:l,subtotal:d,discount:u,packingCharge:h,taxAmount:m,finalGrandTotal:f,roundOff:g}=p(t,o),b=void 0!==e.gstin?String(e.gstin).trim():String(this.config.gstin||"").trim(),w=void 0!==e.fssai?String(e.fssai).trim():String(this.config.fssai||"").trim();if(this.align("center"),this.bold(!0).doubleHeight(!0),this.line(e.name||"Hotel POS"),this.doubleHeight(!1).bold(!1),this.line('"Delighting Our Guest With The True Taste Of Biryani"'),this.line(this.formatter.divider("-")),e.address)for(let t of this.formatter.wrapText(e.address,this.formatter.width))this.line(t);e.phone&&this.line(`Tel: ${e.phone}`),b&&this.line(`GSTIN: ${b}`),w&&this.line(`FSSAI: ${w}`),this.line(this.formatter.divider("-")),this.bold(!0).line(c({gstin:b,taxAmount:m,isDuplicate:i})).bold(!1);let y=!!(t.isMerged||Array.isArray(t.kotBatches)&&t.kotBatches.length>1||t.totalRounds&&t.totalRounds>1||Array.isArray(r)&&r.some(t=>(t.batchNumber||1)>1)),x=Array.isArray(r)&&r.length>0?Math.max(...r.map(t=>t.batchNumber||1)):1,v=t.totalRounds||(Array.isArray(t.kotBatches)&&t.kotBatches.length>1?t.kotBatches.length:Math.max(x,y?2:1));y&&this.line(`[Merged Bill: ${v} Rounds]`),this.line(this.formatter.divider("-")),this.align("left");let N=new Date(t.createdAt).toLocaleDateString(),P=new Date(t.createdAt).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});t.invoiceNo?(this.line(this.formatter.leftRight(`Invoice: #${t.invoiceNo}`,N)),this.line(this.formatter.leftRight(`Order ID: ${t.id}`,P))):this.line(this.formatter.leftRight(`Order ID: ${t.id}`,`${N} ${P}`));let E=t.tableNumber.toLowerCase().includes("takeaway")?t.tokenNumber?`Type: Takeaway (#${t.tokenNumber})`:"Type: Takeaway":`Table: ${t.tableNumber}`,$=t.waiterName?`Waiter: ${t.waiterName}`:"";for(let e of(this.line(this.formatter.leftRight(E,$)),t.customerName&&"guest"!==t.customerName.toLowerCase()&&this.line(`Cust: ${t.customerName}`),y&&this.line(this.formatter.leftRight(`Rounds: ${v} (Combined)`,`Items: ${a}`)),this.line(this.formatter.divider("-")),this.bold(!0),32===this.formatter.width?this.line(this.formatter.leftRight("RATE      QTY","AMOUNT")):this.line("ITEM".padEnd(25," ")+"RATE".padStart(8," ")+"QTY".padStart(5," ")+"AMOUNT".padStart(10," ")),this.bold(!1),this.line(this.formatter.divider("-")),o)){let t=Number(e.price)||0,i=l?t:Math.round(t/1.05*100)/100,r=Math.round(i*e.quantity*100)/100,n=!!(e.isCombo||e.comboItems&&e.comboItems.length>0);for(let t of this.formatter.formatItemRow(n?`[C] ${e.name}`:e.name,e.quantity,i,r))this.line(t);if(n&&e.comboItems&&e.comboItems.length>0){let t=`  Inc: ${e.comboItems.map(t=>`${t.quantity}x ${t.name}`).join(", ")}`;for(let e of this.formatter.wrapText(this.formatter.sanitize(t),this.formatter.width))this.line(e)}}this.line(this.formatter.divider("-")),this.align("left"),this.line(this.formatter.leftRight("Subtotal:",`Rs.${d.toFixed(2)}`)),u>0&&this.line(this.formatter.leftRight("Discount:",`-Rs.${u.toFixed(2)}`)),h>0&&this.line(this.formatter.leftRight("Takeaway Packing (5%):",`+Rs.${h.toFixed(2)}`)),m>0&&(this.line(this.formatter.leftRight("GST (5%):",`+Rs.${m.toFixed(2)}`)),this.line(this.formatter.leftRight("  CGST (2.5%):",`Rs.${(m/2).toFixed(2)}`)),this.line(this.formatter.leftRight("  SGST (2.5%):",`Rs.${(m/2).toFixed(2)}`)));let T=g<0?"Less: Round Off:":g>0?"Add: Round Off:":"Less: Round Off:",R=0===g?"Rs.0.00":g<0?`-Rs.${Math.abs(g).toFixed(2)}`:`+Rs.${g.toFixed(2)}`;if(this.line(this.formatter.leftRight(T,R)),this.line(this.formatter.divider("=")),this.bold(!0).doubleHeight(!0),this.line(this.formatter.leftRight("NET TOTAL:",`Rs.${f.toFixed(2)}`)),this.doubleHeight(!1).bold(!1),t.promotion&&t.promotion.promoDiscount>0&&(this.line(this.formatter.divider("-")),this.bold(!0),this.line(this.formatter.center(`YOU SAVED Rs.${Number(t.promotion.promoDiscount).toFixed(2)}!`)),this.line(this.formatter.center("Grand Opening: Buy 2 Get 1 FREE")),this.bold(!1)),s>0&&(this.line(this.formatter.divider("-")),this.bold(!0),this.line(this.formatter.center(`COMBO SAVINGS: Rs.${s.toFixed(2)}!`)),this.line(this.formatter.center("Special Bundled Meal Deal Savings")),this.bold(!1)),this.line(this.formatter.divider("-")),this.config.upiId){let i="Split"===t.paymentMode||!!(t.splitPayment&&Number(t.splitPayment.upiAmount)>0),r=i&&t.splitPayment?Number(t.splitPayment.upiAmount||0):null,n=null!==r?r:Number(t.totalAmount||0);if(n>0){let r=`upi://pay?pa=${encodeURIComponent(this.config.upiId)}&pn=${encodeURIComponent(e.name||"Hotel POS")}&am=${n.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Order-${t.id}`)}`;this.line(this.formatter.divider("-")),this.align("center"),this.bold(!0),this.line(i?`UPI SHARE: Rs.${n.toFixed(2)}`:"SCAN & PAY WITH ANY UPI"),this.bold(!1),this.qrCode(r,32===this.formatter.width?5:6),this.line("GPay / PhonePe / Paytm / BHIM"),this.line(`UPI ID: ${this.config.upiId}`),this.line(this.formatter.divider("-"))}}if(this.config.footerMessage)for(let t of this.formatter.wrapText(this.config.footerMessage,this.formatter.width))this.line(t);else this.line("Thank you! Visit us again!");return this.feed(2),this.config.autoCut&&this.cut(),this.getBytes()}buildZReport(t,e){if(this.buffer=[],this.init(),this.align("center"),this.bold(!0).doubleHeight(!0),this.line("DAILY SALES REPORT"),this.doubleHeight(!1).bold(!1),this.line(e||"Hotel POS"),this.line(`Date: ${t.date}`),this.line(this.formatter.divider("=")),this.align("left"),this.line(this.formatter.leftRight("Total Bills Settled:",`${t.totalOrders}`)),this.line(this.formatter.leftRight("Dine-In Orders:",`${t.dineInOrders}`)),this.line(this.formatter.leftRight("Takeaway Orders:",`${t.takeawayOrders}`)),this.line(this.formatter.divider("-")),this.bold(!0),this.line("PAYMENT BREAKDOWN:"),this.bold(!1),this.line(this.formatter.leftRight("Cash:",`Rs.${t.cashRevenue.toFixed(2)}`)),this.line(this.formatter.leftRight("UPI / Online:",`Rs.${t.upiRevenue.toFixed(2)}`)),this.line(this.formatter.leftRight("Card:",`Rs.${t.cardRevenue.toFixed(2)}`)),this.line(this.formatter.divider("-")),this.line(this.formatter.leftRight("Discounts Given:",`Rs.${t.totalDiscount.toFixed(2)}`)),this.line(this.formatter.leftRight("Taxes Collected:",`Rs.${t.totalTax.toFixed(2)}`)),t.cashDrawer){this.line(this.formatter.divider("-")),this.bold(!0),this.line("CASH DRAWER RECONCILIATION:"),this.bold(!1),this.line(this.formatter.leftRight("Opening Float:",`Rs.${t.cashDrawer.openingFloat.toFixed(2)}`)),this.line(this.formatter.leftRight("(+) Cash Sales:",`Rs.${t.cashDrawer.cashSales.toFixed(2)}`)),t.cashDrawer.cashExpenses>0&&this.line(this.formatter.leftRight("(-) Cash Expenses:",`-Rs.${t.cashDrawer.cashExpenses.toFixed(2)}`)),this.line(this.formatter.leftRight("Expected Cash:",`Rs.${t.cashDrawer.expectedCash.toFixed(2)}`)),this.line(this.formatter.leftRight("Counted Cash:",`Rs.${t.cashDrawer.actualCash.toFixed(2)}`));let e=0===t.cashDrawer.variance?"Rs.0.00 (BALANCED)":t.cashDrawer.variance>0?`+Rs.${t.cashDrawer.variance.toFixed(2)} (OVER)`:`-Rs.${Math.abs(t.cashDrawer.variance).toFixed(2)} (SHORT)`;this.bold(!0),this.line(this.formatter.leftRight("Discrepancy:",e)),this.bold(!1),t.cashDrawer.notes&&this.line(`Note: ${t.cashDrawer.notes}`)}return this.line(this.formatter.divider("=")),this.bold(!0).doubleHeight(!0),this.line(this.formatter.leftRight("NET REVENUE:",`Rs.${t.totalRevenue.toFixed(2)}`)),this.doubleHeight(!1).bold(!1),this.line(this.formatter.divider("=")),this.feed(3),this.config.autoCut&&this.cut(),this.getBytes()}}var m=t.i(73134),f=t.i(88737);function g(t){return null==t?"":String(t).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#039;")}class b{static async generateUpiQrDataUrl(t,e,i,r){if(!t)return null;try{let n=`upi://pay?pa=${encodeURIComponent(t)}&pn=${encodeURIComponent(e||"Hotel POS")}&am=${i.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Order-${r}`)}`;return await m.default.toDataURL(n,{width:360,margin:2,errorCorrectionLevel:"M",color:{dark:"#000000",light:"#ffffff"}})}catch(t){return console.warn("Failed to generate UPI QR:",t),null}}static renderKOTHtml(t,e=!1,i="80mm"){let r="58mm"===i,n="RUNNING"===t.type||t.batchNumber>1||!!t.isAddon,o="CANCEL"===t.type,a=String(t.tableNumber||"").toLowerCase().includes("takeaway")||!!t.tokenNumber,s=t.items.map(t=>{let e=!t.notes||t.notes.includes("Grand Opening")||t.notes.includes("Buy 2 Get 1")||t.notes.includes("FREE PROMO")?void 0:t.notes,i=!!(t.isCombo||t.comboItems&&t.comboItems.length>0);return`
        <tr style="border-bottom: 1px dashed #000000;">
          <td style="width: 22%; vertical-align: middle; padding: 3px 0; text-align: center;">
            <span style="display: inline-block; font-size: ${r?"13px":"15px"}; font-weight: 900; border: 1.5px solid #000000; color: #000000; padding: 1px 4px; border-radius: 3px; font-variant-numeric: tabular-nums; line-height: 1.1; min-width: 26px; text-align: center;">
              ${g(t.quantity)}\xd7
            </span>
          </td>
          <td style="width: 78%; vertical-align: middle; padding: 3px 0 3px 6px; color: #000000;">
            <div style="font-size: ${r?"12px":"13.5px"}; font-weight: 900; line-height: 1.2; word-break: break-word;">
              ${g(t.name)}
              ${i?`<span style="display: inline-block; font-size: ${r?"9px":"10px"}; font-weight: 900; background: #000000; color: #ffffff; padding: 1px 4px; border-radius: 2px; margin-left: 4px; vertical-align: middle;">[COMBO]</span>`:""}
              ${t.isPromoFree||String(t.name||"").includes("(FREE PROMO)")?`<span style="display: inline-block; font-size: ${r?"9px":"10px"}; font-weight: 900; background: #000000; color: #ffffff; padding: 1px 4px; border-radius: 2px; margin-left: 4px; vertical-align: middle;">★ FREE OFFER</span>`:""}
            </div>
            ${t.comboItems&&t.comboItems.length>0?`
              <div style="font-size: ${r?"9px":"10.5px"}; font-weight: 700; color: #000000; margin-top: 2px; padding: 2px 4px; background: #f8fafc; border-left: 2px solid #000000; border-radius: 2px;">
                ${t.comboItems.map(e=>`<div>+ ${(Number(e.quantity)||1)*t.quantity}\xd7 ${g(e.name)}${e.portion?` (${g(e.portion)})`:""}</div>`).join("")}
              </div>
            `:""}
            ${e?`<div style="font-weight: 800; font-size: ${r?"9px":"10px"}; margin-top: 1.5px; padding: 1px 4px; border: 1px solid #000000; border-radius: 2px; display: inline-block; background: #ffffff;">
                    NOTE: ${g(e)}
                  </div>`:""}
          </td>
        </tr>
      `}).join(""),l=new Date(t.timestamp).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}),d=new Date(t.timestamp).toLocaleDateString();return`
      <div class="kot-receipt" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; -webkit-font-smoothing: antialiased; color: #000000; line-height: 1.25; padding: 0 2px; box-sizing: border-box;">
        ${t.isCatchUp||t.elapsedMinutes&&t.elapsedMinutes>=3?`
        <div style="border: 1.5px solid #000000; border-radius: 3px; padding: 2px 4px; margin-bottom: 3px; font-weight: 900; background: #ffffff; text-align: center; font-size: ${r?"9px":"10px"}; line-height: 1.2;">
          *** OFFLINE CATCH-UP (${t.elapsedMinutes||Math.max(1,Math.round((Date.now()-t.timestamp)/6e4))}M AGO) - VERIFY BEFORE COOKING ***
        </div>`:""}
        ${e?`<div class="center bold" style="font-size: ${r?"11px":"12px"}; margin-bottom: 2px; letter-spacing: 0.5px;">*** DUPLICATE KOT ***</div>`:""}
        ${"Tandoor"===t.kitchenStation?`
        <div class="center bold" style="background: #000000; color: #ffffff; padding: 2px 4px; border-radius: 3px; margin-bottom: 3px; font-size: ${r?"11px":"12.5px"}; letter-spacing: 1px; text-transform: uppercase;">
          *** TANDOOR KITCHEN ***
        </div>
        `:"Normal"===t.kitchenStation?`
        <div class="center bold" style="background: #000000; color: #ffffff; padding: 2px 4px; border-radius: 3px; margin-bottom: 3px; font-size: ${r?"11px":"12.5px"}; letter-spacing: 1px; text-transform: uppercase;">
          *** NORMAL KITCHEN ***
        </div>
        `:""}
        <div class="center bold" style="font-size: ${r?"13px":"14.5px"}; font-weight: 900; letter-spacing: 0.5px; text-transform: uppercase; margin: 2px 0; ${n?"background: #000000; color: #ffffff; padding: 2px 4px; border-radius: 3px;":""}">
          ${o?"*** CANCELLED KOT ***":n?`ADD-ON KOT (ROUND #${g(String(t.batchNumber))})`:`KITCHEN TICKET #${g(String(t.batchNumber))}`}
        </div>
        
        ${n?`
        <div class="center bold" style="font-size: ${r?"9px":"10px"}; margin: 1px 0; color: #000000;">
          * MERGED FOR TABLE ${g(t.tableNumber)} (Within 1 hr) *
        </div>
        `:""}

        <div style="border-top: 1.5px solid #000000; margin: 3px 0;"></div>

        <!-- Order ID, Time & Server -->
        <div style="font-size: ${r?"9.5px":"10.5px"}; font-weight: 700; line-height: 1.3; margin: 2px 0;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span>Order / Inv: <strong>#${g(t.invoiceNo||t.orderId||t.id||"N/A")}</strong> ${n?`(R#${g(String(t.batchNumber))})`:""}</span>
            <span>${l} &bull; ${d}</span>
          </div>
          ${t.waiterName?`
          <div style="margin-top: 1px; font-size: 0.95em; text-transform: uppercase;">
            Server / Waiter: <strong>${g(t.waiterName)}</strong>
          </div>
          `:""}
          ${t.customerPhone?`
          <div style="margin-top: 1px; font-size: 0.95em;">
            Phone: <strong>${g(t.customerPhone)}</strong>
          </div>
          `:""}
          ${t.notes?`
          <div style="margin-top: 2px; font-size: 0.9em; font-weight: 800; border: 1px dashed #000000; padding: 2px 4px; border-radius: 2px;">
            Order Note: ${g(t.notes)}
          </div>
          `:""}
        </div>

        <!-- Compact Table & High-Contrast Guest Box -->
        <div style="border: 1.5px solid #000000; border-radius: 4px; padding: 3px 4px; margin: 3px 0; text-align: center; background: #ffffff;">
          <div style="font-size: ${r?"8px":"9px"}; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #000000;">
            ${a?"TAKEAWAY ORDER":"DINE-IN TABLE"}
          </div>
          ${a?`
          <div style="font-size: ${r?"13px":"15px"}; font-weight: 800; line-height: 1.15; padding: 1px 0; color: #000000; letter-spacing: 0.5px;">
            ${t.tokenNumber?`TOKEN ${String(t.tokenNumber).startsWith("#")?g(String(t.tokenNumber)):`#${g(String(t.tokenNumber))}`}`:t.tableNumber&&"takeaway"!==t.tableNumber.toLowerCase()?g(t.tableNumber).toUpperCase():"TAKEAWAY"}
          </div>
          ${t.tableNumber&&t.tableNumber.toLowerCase().includes("table")?`
          <div style="font-size: ${r?"9.5px":"11px"}; font-weight: 900; background: #000000; color: #ffffff; padding: 1px 4px; border-radius: 2px; margin-top: 2px; letter-spacing: 0.5px;">
            *** PARCEL FOR ${g(t.tableNumber).toUpperCase()} ***
          </div>
          `:""}
          `:`
          <div style="font-size: ${r?"14px":"16px"}; font-weight: 800; line-height: 1.15; padding: 1px 0; color: #000000; letter-spacing: 0.5px;">
            TABLE ${g(t.tableNumber||"1")}
          </div>
          `}
          ${t.customerName?`
          <div style="margin-top: 2px; font-size: ${r?"10.5px":"11.5px"}; font-weight: 800; border-top: 1px solid #000000; padding-top: 2px; color: #000000; letter-spacing: 0.3px; text-transform: uppercase;">
            GUEST / CLIENT: <strong>${g(t.customerName)}</strong>
          </div>
          `:""}
        </div>

        <table style="width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 3px;">
          <thead>
            <tr style="border-top: 1.5px solid #000000; border-bottom: 1.5px solid #000000; font-size: ${r?"10px":"11px"}; font-weight: 900; color: #000000;">
              <th style="width: 22%; text-align: center; padding: 3px 0;">QTY</th>
              <th style="width: 78%; text-align: left; padding: 3px 0 3px 6px;">ITEM ${n?"(NEW)":""}</th>
            </tr>
          </thead>
          <tbody>
            ${s}
          </tbody>
        </table>

        <div style="border-top: 1.5px solid #000000; border-bottom: 1.5px solid #000000; padding: 3px 0; margin-top: 3px;">
          <div style="display: flex; justify-content: space-between; align-items: center; font-size: ${r?"11px":"12px"}; font-weight: 900;">
            <span>${n?"Add-on Items This Round:":"TOTAL ITEMS:"}</span>
            <span style="font-size: ${r?"13px":"15px"}; font-weight: 900; font-variant-numeric: tabular-nums; border: 1.5px solid #000000; padding: 1px 6px; border-radius: 3px;">
              ${t.items.reduce((t,e)=>t+(Number(e.quantity)||1),0)}
            </span>
          </div>
        </div>
      </div>
    `}static async renderCustomerBillHtml(t,e,i={},r=!1){let n=i?.paperWidth==="58mm",o="Split"===t.paymentMode||!!(t.splitPayment&&Number(t.splitPayment.upiAmount)>0),a=o&&t.splitPayment?Number(t.splitPayment.upiAmount||0):null,s=null!==a?a:Number(t.totalAmount||0),l=i?.upiId&&s>0?await this.generateUpiQrDataUrl(i.upiId,e.name,s,t.id):null,d=[...t.items||[]].filter(t=>!t.isVoided);if(t.promotion&&Number(t.promotion.freeQuantity)>0&&!d.some(t=>t.isPromoFree||String(t.name||"").includes("(FREE PROMO)")))if(Array.isArray(t.promotion.items)&&t.promotion.items.length>0)for(let e of t.promotion.items)e.freeQuantity>0&&d.push({id:e.eligibleItemId,name:`${e.eligibleItemName} (FREE PROMO)`,price:0,quantity:Number(e.freeQuantity),isPromoFree:!0,notes:"Grand Opening Offer: Buy 2 Get 1 Free"});else d.push({id:t.promotion.eligibleItemId||10,name:`${t.promotion.eligibleItemName||"Chicken Dum Biryani"} (FREE PROMO)`,price:0,quantity:Number(t.promotion.freeQuantity),isPromoFree:!0,notes:"Grand Opening Offer: Buy 2 Get 1 Free"});let u=!!(t.isMerged||Array.isArray(t.kotBatches)&&t.kotBatches.length>1||t.totalRounds&&t.totalRounds>1||Array.isArray(d)&&d.some(t=>(t.batchNumber||1)>1)),h=Array.isArray(d)&&d.length>0?Math.max(...d.map(t=>t.batchNumber||1)):1,m=t.totalRounds||(Array.isArray(t.kotBatches)&&t.kotBatches.length>1?t.kotBatches.length:Math.max(h,u?2:1)),b=new Map;for(let t of d){let e=`${void 0!==t.id?t.id:""}_${(t.name||"").toLowerCase().trim()}_${t.price}`,i=b.get(e);i?(i.quantity+=Number(t.quantity)||1,(t.isAddon||t.batchNumber&&t.batchNumber>1)&&(i.isAddon=!0),t.isPromoFree&&(i.isPromoFree=!0),t.isCombo&&(i.isCombo=!0)):b.set(e,{id:t.id,name:t.name,quantity:Number(t.quantity)||1,price:Number(t.price)||0,isAddon:!!(t.isAddon||t.batchNumber&&t.batchNumber>1),isPromoFree:!!t.isPromoFree,isCombo:!!t.isCombo,originalPrice:t.originalPrice,savingsAmount:t.savingsAmount,comboItems:t.comboItems})}let w=Array.from(b.values()),y=w.reduce((t,e)=>t+e.quantity,0),x=w.reduce((t,e)=>t+(e.savingsAmount?e.savingsAmount*e.quantity:0),0),{isTaxExempt:v,subtotal:N,discount:P,packingCharge:E,taxAmount:$,finalGrandTotal:T,roundOff:R}=p(t,w),A=w.map(t=>{let e=Number(t.price)||0,i=!!(t.isPromoFree||0===e||String(t.name||"").includes("(FREE PROMO)")),r=!!(t.isCombo||t.comboItems&&t.comboItems.length>0),o=v?e:Math.round(e/1.05*100)/100,a=Math.round(o*t.quantity*100)/100;return n?`
            <tr style="border: none;">
              <td colspan="3" style="font-size: 10px; font-weight: 700; padding: 3px 0 1px 0; word-break: break-word; color: #000000; line-height: 1.25;">
                ${g(t.name)} ${i?'<span style="font-size: 9px; font-weight: 900; background: #000; color: #fff; padding: 0 3px; border-radius: 2px;">FREE</span>':""}${r?'<span style="font-size: 8.5px; font-weight: 900; background: #000; color: #fff; padding: 0 3px; border-radius: 2px; margin-left: 3px;">COMBO</span>':""}
                ${r&&t.comboItems&&t.comboItems.length>0?`
                  <div style="font-size: 8px; font-weight: 600; color: #333333; margin-top: 1px;">
                    Inc: ${t.comboItems.map(t=>`${t.quantity}\xd7 ${g(t.name)}`).join(", ")}
                  </div>
                `:""}
              </td>
            </tr>
            <tr style="border: none;">
              <td style="width: 32%; text-align: right; padding: 0 0 3px 0; font-size: 10px; font-weight: 700; font-variant-numeric: tabular-nums; color: #000000;">${i?"0.00":o.toFixed(2)}</td>
              <td style="width: 28%; text-align: right; font-weight: 700; font-size: 10px; padding: 0 0 3px 0; font-variant-numeric: tabular-nums; color: #000000;">${g(t.quantity)}\xd7</td>
              <td style="width: 40%; text-align: right; padding: 0 1px 3px 0; font-size: 10.5px; font-weight: 800; font-variant-numeric: tabular-nums; color: #000000;" class="bold">${i?"FREE":a.toFixed(2)}</td>
            </tr>
          `:`
          <tr style="border: none;">
            <td style="width: 46%; text-align: left; padding: 4px 2px 4px 0; font-size: 10.5px; font-weight: 700; word-break: break-word; line-height: 1.25; color: #000000;">
              ${g(t.name)} ${i?'<span style="font-size: 9px; font-weight: 900; background: #000; color: #fff; padding: 1px 3px; border-radius: 2px; margin-left: 3px;">FREE</span>':""}${r?'<span style="font-size: 8.5px; font-weight: 900; background: #000; color: #fff; padding: 1px 3px; border-radius: 2px; margin-left: 3px;">COMBO</span>':""}
              ${r&&t.comboItems&&t.comboItems.length>0?`
                <div style="font-size: 8.5px; font-weight: 600; color: #333333; margin-top: 1px;">
                  Includes: ${t.comboItems.map(t=>`${t.quantity}\xd7 ${g(t.name)}`).join(", ")}
                </div>
              `:""}
            </td>
            <td style="width: 18%; text-align: right; padding: 4px 2px 4px 0; font-size: 10.5px; font-weight: 700; font-variant-numeric: tabular-nums; color: #000000;">${i?"0.00":o.toFixed(2)}</td>
            <td style="width: 14%; text-align: right; padding: 4px 2px 4px 0; font-size: 10.5px; font-weight: 700; font-variant-numeric: tabular-nums; color: #000000;">${g(t.quantity)}\xd7</td>
            <td style="width: 22%; text-align: right; padding: 4px 1px 4px 0; font-size: 11px; font-weight: 800; font-variant-numeric: tabular-nums; color: #000000;" class="bold">${i?"FREE":a.toFixed(2)}</td>
          </tr>
        `}).join(""),I=new Date(t.createdAt).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}),C=new Date(t.createdAt).toLocaleDateString(),S=void 0!==e.gstin?String(e.gstin).trim():String(i?.gstin||"").trim(),O=void 0!==e.fssai?String(e.fssai).trim():String(i?.fssai||"").trim(),k=String(t.tableNumber||"").toLowerCase().includes("takeaway")||"Takeaway"===t.orderType;"Split"===t.paymentMode?t.splitPayment&&(t.splitPayment.cashAmount,t.splitPayment.upiAmount):String(t.paymentMode||"Pending").toUpperCase(),"Completed"===t.status||t.paymentMode&&String(t.paymentMode).toLowerCase();let D=e.tagline||e?.tagline||i?.headerMessage||"Delighting Our Guest With The True Taste Of Biryani";return`
      <div class="customer-bill" style="font-size: ${n?"10px":"11px"}; line-height: 1.25; color: #000000; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; -webkit-font-smoothing: antialiased; padding: 0 2px; box-sizing: border-box;">
        <div class="center" style="margin-bottom: 3px;">
          <!-- Restaurant Logo (Black & White for Thermal Bill) -->
          <div style="margin-bottom: 3px; display: flex; justify-content: center; align-items: center;">
            <img
              src="${f.RESTAURANT_LOGO_THERMAL_BASE64||f.RESTAURANT_LOGO_THERMAL_URL}"
              alt="Restaurant Logo"
              style="max-height: ${n?"44px":"56px"}; max-width: ${n?"130px":"175px"}; height: auto; width: auto; object-fit: contain; display: block; margin: 0 auto; image-rendering: -webkit-optimize-contrast; image-rendering: crisp-edges; image-rendering: pixelated;"
            />
          </div>
          <!-- Restaurant Name -->
          <div class="bold" style="margin: 2px 0 1px 0; font-size: ${n?"16px":"18px"}; font-weight: 900; letter-spacing: 0.5px; text-transform: uppercase; color: #000000; line-height: 1.15;">
            ${g(e.name||"Hotel POS")}
          </div>
          <!-- Tagline -->
          <div style="font-size: ${n?"9.5px":"10px"}; font-weight: 600; font-style: italic; letter-spacing: 0.1px; color: #000000; margin: 1px 0 3px 0; line-height: 1.2;">
            "${g(D)}"
          </div>

          <!-- Address -->
          ${e.address?`<div style="font-size: ${n?"9px":"10px"}; font-weight: 600; color: #000000; margin: 1px 0; line-height: 1.2;">${g(e.address)}</div>`:""}

          <!-- Phone -->
          ${e.phone?`<div style="font-size: ${n?"9.5px":"10.5px"}; font-weight: 700; color: #000000; margin: 1px 0; line-height: 1.2;">Ph: ${g(e.phone)}</div>`:""}

          <!-- GSTIN & FSSAI -->
          ${S||O?`<div style="font-size: ${n?"9px":"10px"}; font-weight: 700; color: #000000; margin: 1px 0; line-height: 1.2;">${S?`GSTIN: ${g(S)}`:""}${S&&O?" &bull; ":""}${O?`FSSAI: ${g(O)}`:""}</div>`:""}

          <!-- Solid line divider above Document Title -->
          <div style="border-top: 1px solid #000000; margin: 4px 0 3px 0;"></div>

          <!-- Tax Invoice / Bill Title -->
          <div style="margin: 2px 0; font-size: ${n?"11px":"12px"}; font-weight: 900; letter-spacing: 1.2px; text-transform: uppercase; color: #000000;">
            ${c({gstin:S,taxAmount:$,isDuplicate:r})}
          </div>

          <!-- Solid line divider below Document Title -->
          <div style="border-top: 1px solid #000000; margin: 3px 0 4px 0;"></div>
        </div>

        ${u?`
        <div style="text-align: center; font-size: 0.85em; font-weight: 800; background: #ffffff; padding: 2px 4px; margin: 2px 0; border: 1px solid #000000; border-radius: 3px;">
          [Merged Bill: ${g(m)} Rounds &bull; ${y} Items]
        </div>
        `:""}

        <div style="font-size: ${n?"10px":"10.5px"}; font-weight: 700; color: #000000; line-height: 1.3; margin-bottom: 4px;">
          <div style="display: flex; justify-content: space-between;">
            <span class="bold">${t.invoiceNo?`Invoice: #${g(t.invoiceNo)}`:"Bill: Running"}</span>
            <span>${C} ${I}</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin-top: 1px;">
            <span class="bold">${k?t.tokenNumber?`TYPE: TAKEAWAY (#${g(String(t.tokenNumber))})`:t.tableNumber&&"takeaway"!==t.tableNumber.toLowerCase()?g(t.tableNumber).toUpperCase():"TYPE: TAKEAWAY":`TABLE: ${g(t.tableNumber)}`}</span>
            ${t.waiterName?`<span>Waiter: <strong>${g(t.waiterName)}</strong></span>`:""}
          </div>
          ${t.customerName&&"guest"!==t.customerName.toLowerCase()?`
          <div style="display: flex; justify-content: space-between; margin-top: 1px; font-size: 0.95em; color: #000000;">
            <span>Customer: ${g(t.customerName)}</span>
          </div>
          `:""}
        </div>

        <table style="width: 100%; border-collapse: collapse; table-layout: fixed;">
          <thead>
            <tr style="border-top: 1.5px solid #000000; border-bottom: 1.5px solid #000000; font-size: ${n?"10px":"11px"}; font-weight: 900; color: #000000;">
              ${n?'<th class="right" style="width: 32%; text-align: right; padding: 4px 0; font-weight: 900;">RATE</th><th class="right" style="width: 28%; text-align: right; padding: 4px 0; font-weight: 900;">QTY</th><th class="right" style="width: 40%; text-align: right; padding: 4px 1px 4px 0; font-weight: 900;">AMOUNT</th>':'<th class="left" style="width: 46%; text-align: left; padding: 4px 0; font-weight: 900;">ITEM</th><th class="right" style="width: 18%; text-align: right; padding: 4px 2px 4px 0; font-weight: 900;">RATE</th><th class="right" style="width: 14%; text-align: right; padding: 4px 2px 4px 0; font-weight: 900;">QTY</th><th class="right" style="width: 22%; text-align: right; padding: 4px 1px 4px 0; font-weight: 900;">AMOUNT</th>'}
            </tr>
          </thead>
          <tbody>
            ${A}
          </tbody>
        </table>

        <div style="border-top: 1px solid #000000; margin-top: 4px; padding-top: 4px;"></div>

        <div style="font-size: ${n?"10px":"10.5px"}; font-weight: 700; color: #000000; padding-right: 1px; line-height: 1.35;">
          <div style="display: flex; justify-content: space-between; align-items: center; padding: 2px 0;">
            <span>Subtotal:</span>
            <span style="text-align: right; font-variant-numeric: tabular-nums;">₹${N.toFixed(2)}</span>
          </div>
          ${P>0?`<div style="display: flex; justify-content: space-between; align-items: center; padding: 2px 0;">
                  <span>Discount:</span>
                  <span style="text-align: right; font-variant-numeric: tabular-nums;">-₹${P.toFixed(2)}</span>
                </div>`:""}
          ${E>0?`<div style="display: flex; justify-content: space-between; align-items: center; padding: 2px 0; font-weight: 800; color: #000000;">
                  <span>Takeaway Packing (5%):</span>
                  <span style="text-align: right; font-variant-numeric: tabular-nums;">+₹${E.toFixed(2)}</span>
                </div>`:""}
          ${$>0?`
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 2px 0; font-weight: 800; color: #000000;">
                <span>GST (5%):</span>
                <span style="text-align: right; font-variant-numeric: tabular-nums;">+₹${$.toFixed(2)}</span>
              </div>
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.5px 0 1px 12px; font-size: 0.92em; font-weight: 600; color: #000000;">
                <span>CGST (2.5%):</span>
                <span style="text-align: right; font-variant-numeric: tabular-nums;">₹${($/2).toFixed(2)}</span>
              </div>
              <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.5px 0 1px 12px; font-size: 0.92em; font-weight: 600; color: #000000;">
                <span>SGST (2.5%):</span>
                <span style="text-align: right; font-variant-numeric: tabular-nums;">₹${($/2).toFixed(2)}</span>
              </div>
              `:""}
          <div style="display: flex; justify-content: space-between; align-items: center; padding: 2px 0;">
            <span>${R<0?"Less: Round Off:":R>0?"Add: Round Off:":"Round Off:"}</span>
            <span style="text-align: right; font-variant-numeric: tabular-nums;">${0===R?"₹0.00":R<0?`-₹${Math.abs(R).toFixed(2)}`:`+₹${R.toFixed(2)}`}</span>
          </div>
        </div>

        <div style="border-top: 2px solid #000000; border-bottom: 2px solid #000000; padding: 6px 0; margin: 7px 0;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span class="bold" style="font-size: ${n?"13px":"15px"}; font-weight: 900; letter-spacing: 0.5px; color: #000000;">NET TOTAL:</span>
            <span class="bold" style="font-size: ${n?"18px":"21px"}; font-weight: 900; text-align: right; font-variant-numeric: tabular-nums; color: #000000;">₹${T.toFixed(2)}</span>
          </div>
        </div>

        ${t.promotion?.promoDiscount>0?`
          <div style="margin: 5px 0; padding: 4px; border: 1.5px dashed #000000; border-radius: 4px; text-align: center; color: #000000;">
            <div style="font-size: ${n?"10px":"11px"}; font-weight: 900; letter-spacing: 0.5px;">
              YOU SAVED ₹${Number(t.promotion.promoDiscount).toFixed(2)}!
            </div>
            <div style="font-size: ${n?"8.5px":"9.5px"}; font-weight: 700;">
              Grand Opening Offer: Buy 2 Get 1 Free Applied
            </div>
          </div>
          `:""}

        ${x>0?`
          <div style="margin: 5px 0; padding: 4px; border: 1.5px dashed #000000; border-radius: 4px; text-align: center; color: #000000;">
            <div style="font-size: ${n?"10px":"11px"}; font-weight: 900; letter-spacing: 0.5px;">
              COMBO SAVINGS: ₹${x.toFixed(2)}!
            </div>
            <div style="font-size: ${n?"8.5px":"9.5px"}; font-weight: 700;">
              Special Bundled Value Meal Pricing Applied
            </div>
          </div>
          `:""}

        ${"Split"===t.paymentMode&&t.splitPayment?`
          <div style="font-size: 0.9em; padding: 3px 0; border-bottom: 1px solid #000000; margin-bottom: 4px;">
            <div style="display: flex; justify-content: space-between; padding: 1px 0;">
              <span>• Cash Paid:</span>
              <span style="font-weight: 800; text-align: right; font-variant-numeric: tabular-nums;">₹${Number(t.splitPayment.cashAmount||0).toFixed(2)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; padding: 1px 0;">
              <span>• UPI Paid:</span>
              <span style="font-weight: 800; text-align: right; font-variant-numeric: tabular-nums;">₹${Number(t.splitPayment.upiAmount||0).toFixed(2)}</span>
            </div>
          </div>
        `:""}

        ${l?`
          <div class="qr-container center" style="margin: 6px auto; text-align: center; border: none; padding: 0;">
            <div style="font-size: ${n?"10px":"11px"}; font-weight: 900; letter-spacing: 0.8px; text-transform: uppercase; margin-bottom: 5px; color: #000000;">
              ${o?`UPI SHARE: ₹${s.toFixed(2)}`:"SCAN & PAY WITH ANY UPI APP"}
            </div>
            <div style="display: inline-block; background: #ffffff; padding: 4px; border: 1.5px solid #000000; border-radius: 4px; margin: 0 auto;">
              <img
                src="${l}"
                alt="UPI QR Code"
                style="width: ${n?"112px":"136px"}; height: ${n?"112px":"136px"}; margin: 0 auto; display: block; border: none; outline: none; image-rendering: -webkit-optimize-contrast; image-rendering: crisp-edges; image-rendering: pixelated;"
              />
            </div>
            <div style="font-size: ${n?"9px":"9.5px"}; font-weight: 700; color: #000000; margin-top: 5px; letter-spacing: 0.3px; line-height: 1.2;">
              Google Pay &bull; PhonePe &bull; Paytm &bull; BHIM
            </div>
            <div style="font-size: ${n?"8.5px":"9px"}; font-weight: 700; margin-top: 2px; color: #000000;">
              UPI ID: ${g(i.upiId)}
            </div>
          </div>
          <div style="border-top: 1px solid #000000; margin: 6px 0 4px 0;"></div>
        `:""}

        <div class="center" style="margin-top: 5px; font-size: ${n?"9px":"10px"}; font-weight: 700; color: #000000;">
          ${g(i.footerMessage||"Thank you! Visit again.")}
        </div>
      </div>
    `}static renderZReportHtml(t,e,i="80mm"){return`
      <div class="z-report">
        <div class="center">
          <div class="double-size bold">DAILY SALES REPORT</div>
          <div class="bold" style="margin-top: 2px;">${g(e||"Hotel POS")}</div>
          <div style="font-size: 0.92em; font-weight: 800; color: #000000;">Date: ${g(t.date)}</div>
        </div>

        <div class="divider-double"></div>

        <div style="font-size: 0.95em;">
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Total Bills Settled:</span>
            <span class="bold">${t.totalOrders}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Dine-In Orders:</span>
            <span>${t.dineInOrders}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Takeaway Orders:</span>
            <span>${t.takeawayOrders}</span>
          </div>
        </div>

        <div class="divider-dash"></div>

        <div class="bold" style="margin-bottom: 4px;">PAYMENT MODE BREAKDOWN</div>
        <div style="font-size: 0.95em;">
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Cash:</span>
            <span class="bold">₹${t.cashRevenue.toFixed(2)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>UPI / Online:</span>
            <span class="bold">₹${t.upiRevenue.toFixed(2)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Card:</span>
            <span class="bold">₹${t.cardRevenue.toFixed(2)}</span>
          </div>
        </div>

        <div class="divider-dash"></div>

        <div style="font-size: 0.95em;">
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Discounts Given:</span>
            <span>₹${t.totalDiscount.toFixed(2)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding: 2px 0;">
            <span>Taxes Collected:</span>
            <span>₹${t.totalTax.toFixed(2)}</span>
          </div>
        </div>

        ${t.cashDrawer?`
          <div class="divider-dash"></div>
          <div class="bold" style="margin-bottom: 4px; font-size: 0.95em;">CASH DRAWER RECONCILIATION</div>
          <div style="font-size: 0.95em;">
            <div style="display: flex; justify-content: space-between; padding: 2px 0;">
              <span>Opening Float:</span>
              <span class="bold">₹${t.cashDrawer.openingFloat.toFixed(2)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; padding: 2px 0;">
              <span>(+) Cash Sales:</span>
              <span class="bold">₹${t.cashDrawer.cashSales.toFixed(2)}</span>
            </div>
            ${t.cashDrawer.cashExpenses>0?`
              <div style="display: flex; justify-content: space-between; padding: 2px 0; color: #b91c1c;">
                <span>(-) Cash Expenses:</span>
                <span class="bold">-₹${t.cashDrawer.cashExpenses.toFixed(2)}</span>
              </div>
            `:""}
            <div style="display: flex; justify-content: space-between; padding: 2px 0; font-weight: 700;">
              <span>Expected in Drawer:</span>
              <span>₹${t.cashDrawer.expectedCash.toFixed(2)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; padding: 2px 0; font-weight: 700;">
              <span>Actual Counted Cash:</span>
              <span>₹${t.cashDrawer.actualCash.toFixed(2)}</span>
            </div>
            <div style="display: flex; justify-content: space-between; padding: 3px 0; font-weight: 800; border-top: 1px dashed #000; margin-top: 2px;">
              <span>Cash Discrepancy:</span>
              <span class="${t.cashDrawer.variance<0?"color: #b91c1c;":""}">
                ${0===t.cashDrawer.variance?"₹0.00 (BALANCED)":t.cashDrawer.variance>0?`+₹${t.cashDrawer.variance.toFixed(2)} (OVER)`:`-₹${Math.abs(t.cashDrawer.variance).toFixed(2)} (SHORT)`}
              </span>
            </div>
            ${t.cashDrawer.notes?`
              <div style="font-size: 0.85em; color: #4b5563; margin-top: 2px; font-style: italic;">
                Note: ${g(t.cashDrawer.notes)}
              </div>
            `:""}
          </div>
        `:""}

        <div class="divider-double"></div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin: 6px 0;">
          <span class="bold" style="font-size: 1.15em;">NET SALES:</span>
          <span class="double-size bold">₹${t.totalRevenue.toFixed(2)}</span>
        </div>

        <div class="divider-double"></div>

        <div class="center" style="font-size: 0.85em; margin-top: 6px;">
          Generated on ${new Date().toLocaleString()}
        </div>
      </div>
    `}}t.s(["ReceiptRenderer",0,b],12651);let w=["000018f0-0000-1000-8000-00805f9b34fb","e7810a71-73ae-499d-8c15-faa9aef0c3f2","49535343-fe7d-4ae5-8fa9-9fafd205e455","0000ffe0-0000-1000-8000-00805f9b34fb","0000ff00-0000-1000-8000-00805f9b34fb"];class y{static device=null;static characteristic=null;static isSupported(){return"u">typeof navigator&&"bluetooth"in navigator}static isConnected(){return!!(this.device?.gatt?.connected&&this.characteristic)}static getDeviceName(){return this.device?.name||null}static async connect(){if(!this.isSupported())throw Error("Web Bluetooth is not supported on this browser. Please use Universal System Print (works with all printers).");try{let t=navigator;if(!t.bluetooth||"function"!=typeof t.bluetooth.requestDevice)throw Error("Web Bluetooth API is disabled in this browser. Please use Universal System Print (works with all printers paired in Windows/Android).");let e=await t.bluetooth.requestDevice({acceptAllDevices:!0,optionalServices:w});this.device=e;let i=await e.gatt.connect();for(let t of w)try{let e=await i.getPrimaryService(t);for(let t of(await e.getCharacteristics()))if(t.properties.write||t.properties.writeWithoutResponse){this.characteristic=t;break}if(this.characteristic)break}catch{}if(!this.characteristic)for(let t of(await i.getPrimaryServices())){for(let e of(await t.getCharacteristics()))if(e.properties.write||e.properties.writeWithoutResponse){this.characteristic=e;break}if(this.characteristic)break}if(!this.characteristic)throw Error("No writable ESC/POS print channel found on this Bluetooth device.");return!0}catch(t){if("NotFoundError"===t.name&&(t.message?.includes("globally disabled")||t.message?.includes("disabled")))throw Error("Web Bluetooth API is disabled in this browser settings. Using Universal System Print instead (works with your Bluetooth printer!).");if("NotFoundError"===t.name&&t.message?.includes("User cancelled"))throw Error("Bluetooth pairing cancelled.");throw t}}static async print(t){if(this.isConnected()||await this.connect(),!this.characteristic)throw Error("Bluetooth printer characteristic not ready.");for(let e=0;e<t.length;e+=100){let i=t.slice(e,e+100);this.characteristic.properties.write?await this.characteristic.writeValue(i):await this.characteristic.writeValueWithoutResponse(i),await new Promise(t=>setTimeout(t,20))}return!0}static disconnect(){this.device?.gatt?.connected&&this.device.gatt.disconnect(),this.device=null,this.characteristic=null}}t.s(["WebBluetoothDriver",0,y],53222);class x{static serialPort=null;static usbDevice=null;static endpointNumber=null;static isSupported(){return"u">typeof navigator&&("serial"in navigator||"usb"in navigator)}static async connect(){let t=navigator;if("serial"in t)try{let e=await t.serial.requestPort();return await e.open({baudRate:9600}),this.serialPort=e,!0}catch(t){console.warn("WebSerial request cancelled or failed, trying WebUSB...",t)}if("usb"in t)try{let e=await t.usb.requestDevice({filters:[]});await e.open(),await e.selectConfiguration(1),await e.claimInterface(0);let i=e.configuration.interfaces[0].alternates[0].endpoints.find(t=>"out"===t.direction);return i&&(this.endpointNumber=i.endpointNumber),this.usbDevice=e,!0}catch(t){throw console.error("WebUSB connection failed:",t),t}throw Error("Neither WebSerial nor WebUSB is supported or permitted on this browser.")}static async print(t){if(this.serialPort&&this.serialPort.writable){let e=this.serialPort.writable.getWriter();return await e.write(t),e.releaseLock(),!0}return this.usbDevice&&null!==this.endpointNumber?(await this.usbDevice.transferOut(this.endpointNumber,t),!0):(await this.connect(),this.print(t))}static async disconnect(){this.serialPort&&(await this.serialPort.close(),this.serialPort=null),this.usbDevice&&(await this.usbDevice.close(),this.usbDevice=null)}}var v=t.i(40944),N=t.i(28052);let P=[{id:10,name:"Chicken Dum Biryani",freePromoName:"Chicken Dum Biryani (FREE PROMO)",defaultPrice:180,dietary:"Non-Veg",kitchen:"Normal"},{id:11,name:"Chicken 65 Biryani",freePromoName:"Chicken 65 Biryani (FREE PROMO)",defaultPrice:200,dietary:"Non-Veg",kitchen:"Normal"}];function E(t){return 10===Number(t?.id)||"chicken dum biryani"===String(t?.name||"").trim().toLowerCase()}function $(t){return 11===Number(t?.id)||"chicken 65 biryani"===String(t?.name||"").trim().toLowerCase()}function T(t,e=!0){if(!e)return{freeItems:[]};let i=t.filter(t=>!t.isPromoFree&&!String(t.name||"").includes("(FREE PROMO)")),r=[],n=[],o=0,a=0,s=0;for(let t of P){let e=10===t.id?E:$,l=i.filter(t=>e(t));if(0===l.length)continue;let d=l.reduce((t,e)=>t+Math.max(0,Math.floor(Number(e.quantity)||0)),0),u=Math.floor(d/2);if(u<=0)continue;let p=Math.max(0,Number(l[0].price)||t.defaultPrice),c=u*p;r.push({id:t.id,name:t.freePromoName,price:0,quantity:u,dietary:t.dietary,kitchen:t.kitchen,isPromoFree:!0,notes:"Grand Opening Offer: Buy 2 Get 1 Free"}),n.push({eligibleItemId:t.id,eligibleItemName:t.name,paidQuantity:d,freeQuantity:u,totalQuantity:d+u,unitPrice:p,promoDiscount:c}),o+=d,a+=u,s+=c}if(0===r.length)return{freeItems:[]};let l=n[0];return{freeItems:r,promotionSnapshot:{id:"opening-biryani-b2g1",name:n.length>1?"Grand Opening: Buy 2 Get 1 Free (Dum & 65 Biryani)":`Grand Opening: Buy 2 Get 1 Free ${l.eligibleItemName}`,eligibleItemId:l.eligibleItemId,eligibleItemName:n.length>1?n.map(t=>t.eligibleItemName).join(" & "):l.eligibleItemName,paidQuantity:o,freeQuantity:a,totalQuantity:o+a,unitPrice:1===n.length?l.unitPrice:void 0,promoDiscount:s,items:n}}}t.s(["calculateOpeningOffer",0,T,"isPromoEligibleDish",0,function(t){return E(t)||$(t)}],14523);class R{static printQueue=Promise.resolve();static enqueuePrint(t){let e=R.printQueue.then(async()=>{try{let e=await t();return await new Promise(t=>setTimeout(t,50)),e}catch(t){throw await new Promise(t=>setTimeout(t,50)),t}},async e=>{console.warn("Recovering from prior print job error:",e);try{let e=await t();return await new Promise(t=>setTimeout(t,50)),e}catch(t){throw await new Promise(t=>setTimeout(t,50)),t}});return R.printQueue=e.catch(()=>{}),e}static async printKOT(t,e=!1,i){let n={...r(i),...i},o=!!(i?.openingOfferEnabled!==void 0?i.openingOfferEnabled:n?.openingOfferEnabled),s=Array.isArray(t.items)?[...t.items]:[];if(o){if(!s.some(t=>t.isPromoFree||String(t.name||"").includes("(FREE PROMO)"))){let t=T(s,!0);t.freeItems.length>0&&s.push(...t.freeItems)}}else s=s.filter(t=>!t.isPromoFree&&!String(t.name||"").includes("(FREE PROMO)"));s=s.map(t=>t.notes&&(t.notes.includes("Grand Opening")||t.notes.includes("Buy 2 Get 1")||t.notes.includes("FREE PROMO"))?{...t,notes:void 0}:t);let l={...t,items:s},p=i?.kitchenPrinterEnabled!==void 0?!!i.kitchenPrinterEnabled:!1!==n.kitchenPrinterEnabled,c=i?.tandoorPrinterEnabled!==void 0?!!i.tandoorPrinterEnabled:!1!==n.tandoorPrinterEnabled;if("Normal"===l.kitchenStation&&!p)return{success:!1,message:"Normal Kitchen printer is toggled OFF in settings."};if("Tandoor"===l.kitchenStation&&!c)return{success:!1,message:"Tandoor Kitchen printer is toggled OFF in settings."};if(!p&&!c)return{success:!1,message:"All kitchen printers are currently toggled OFF in settings."};if(c&&n.tandoorPrinterName&&n.tandoorPrinterName.trim()&&n.tandoorPrinterName!==n.kitchenPrinterName&&!l.kitchenStation&&!i?.skipMultiKitchenSplit){let{normalItems:t,tandoorItems:i}=(0,N.splitKOTItemsByStation)(l.items||[]);if(t.length>0&&i.length>0){let r={success:!0,message:""};p&&(r=await this.printKOT({...l,items:t,kitchenStation:"Normal"},e,{...n,windowsPrinterName:n.kitchenPrinterName||n.windowsPrinterName,skipMultiKitchenSplit:!0}),await new Promise(t=>setTimeout(t,80)));let o={success:!0,message:""};return c&&(o=await this.printKOT({...l,items:i,kitchenStation:"Tandoor"},e,{...n,windowsPrinterName:n.tandoorPrinterName,skipMultiKitchenSplit:!0})),{success:r.success||o.success,message:p?"KOT printed to Normal & Tandoor kitchens":"Tandoor KOT printed (Normal Kitchen OFF)"}}if(i.length>0&&c)return this.printKOT({...l,items:i,kitchenStation:"Tandoor"},e,{...n,windowsPrinterName:n.tandoorPrinterName,skipMultiKitchenSplit:!0});if(t.length>0&&p)return this.printKOT({...l,items:t,kitchenStation:"Normal"},e,{...n,windowsPrinterName:n.kitchenPrinterName||n.windowsPrinterName,skipMultiKitchenSplit:!0});else if(t.length>0&&!p)return{success:!1,message:"Normal Kitchen printer is toggled OFF in settings."}}let m=await this.enqueuePrint(async()=>{let t=i?.windowsPrinterName!==void 0?i.windowsPrinterName:"Tandoor"===l.kitchenStation?n.tandoorPrinterName||n.kitchenPrinterName||n.windowsPrinterName||"":n.kitchenPrinterName||n.windowsPrinterName||"";try{if(window.electronAPI?.isElectron){let i=b.renderKOTHtml(l,e,n.paperWidth);return{success:await d.printHtml(i,n.paperWidth,t,"Tandoor"===l.kitchenStation?"Tandoor":"NormalKitchen")}}if("windows-spooler"===n.engine&&t&&t.trim()){let i=new u(n.paperWidth),r=[];if(l.isCatchUp||l.elapsedMinutes&&l.elapsedMinutes>=3){let t=l.elapsedMinutes||Math.max(1,Math.round((Date.now()-l.timestamp)/6e4));r.push(i.divider("=")),r.push(i.center("*** OFFLINE CATCH-UP TICKET ***")),r.push(i.center("*** ORDER PLACED "+t+"M AGO ***")),r.push(i.center("*** VERIFY BEFORE COOKING ***")),r.push(i.divider("="))}e&&r.push(i.center("*** DUPLICATE KOT ***")),"Tandoor"===l.kitchenStation?(r.push(i.divider("=")),r.push(i.center("*** TANDOOR KITCHEN ***")),r.push(i.divider("="))):"Normal"===l.kitchenStation&&(r.push(i.divider("=")),r.push(i.center("*** NORMAL KITCHEN ***")),r.push(i.divider("=")));let o="RUNNING"===l.type||l.batchNumber>1||!!l.isAddon;for(let t of(o?(r.push(i.center(`*** ADD-ON KOT (ROUND #${l.batchNumber}) ***`)),r.push(i.center(`* MERGED INTO ORDER ${l.orderId} *`)),r.push(i.center(`* NEW ITEMS ONLY - TABLE ${l.tableNumber} *`))):"CANCEL"===l.type?r.push(i.center("*** CANCELLED KOT ***")):r.push(i.center(`KITCHEN TICKET #${l.batchNumber}`)),r.push(i.divider("=")),r.push(i.leftRight(`Order: ${l.invoiceNo||l.orderId}${o?` (R#${l.batchNumber})`:""}`,new Date(l.timestamp).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}))),(l.waiterName||l.customerName)&&r.push(i.leftRight(l.customerName?`Guest: ${l.customerName}`:"",l.waiterName?`Server: ${l.waiterName}`:"")),l.customerPhone&&r.push(i.left(`Phone: ${l.customerPhone}`)),l.notes&&r.push(i.left(`Note: ${l.notes}`)),r.push(i.center(`TABLE: ${l.tableNumber}${l.customerName?` (GUEST: ${l.customerName.toUpperCase()})`:""}`)),r.push(i.divider("-")),r.push(i.leftRight(o?" QTY  ADD-ON ITEM":" QTY  ITEM","NOTES")),r.push(i.divider("-")),l.items))r.push(...i.formatKOTItemRow(t.name,t.quantity,t.notes));r.push(i.divider("=")),r.push(i.center(o?`Add-on Items: ${l.items.reduce((t,e)=>t+e.quantity,0)}`:`Total Items: ${l.items.reduce((t,e)=>t+e.quantity,0)}`)),r.push("\r\n\r\n");let a=await (0,v.printSilentViaWindows)(r.join("\r\n"),t);if(a.success)return a;console.warn("Direct Windows spooler message:",a.message,"- falling back to Universal Print")}if("bluetooth"===n.engine){let t=new h(n).buildKOT(l,e);return await y.print(t),{success:!0}}if("usb"===n.engine){let t=new h(n).buildKOT(l,e);return await x.print(t),{success:!0}}let i=b.renderKOTHtml(l,e,n.paperWidth);return{success:await d.printHtml(i,n.paperWidth,t,"Tandoor"===l.kitchenStation?"Tandoor":"NormalKitchen")}}catch(i){if(console.warn("Print error:",i.message||i),"windows-spooler"===n.engine)return{success:!1,message:i.message||"Windows direct print failed"};try{let i=b.renderKOTHtml(l,e,n.paperWidth);return{success:await d.printHtml(i,n.paperWidth,t,"Tandoor"===l.kitchenStation?"Tandoor":"NormalKitchen"),message:"Printed via Universal Print"}}catch(t){return{success:!1,message:t.message||"Print failed"}}}});return m?.success&&t.orderId&&a(t.orderId,t.batchNumber||1),m}static async printKOTCancellation(t,e){let i={...r(e),...e},n=e?.kitchenPrinterEnabled!==void 0?!!e.kitchenPrinterEnabled:!1!==i.kitchenPrinterEnabled,o=e?.tandoorPrinterEnabled!==void 0?!!e.tandoorPrinterEnabled:!1!==i.tandoorPrinterEnabled;if(o&&i.tandoorPrinterName&&i.tandoorPrinterName.trim()&&i.tandoorPrinterName!==i.kitchenPrinterName&&!e?.skipMultiKitchenSplit&&Array.isArray(t.items)&&t.items.length>0){let{normalItems:e,tandoorItems:r}=(0,N.splitKOTItemsByStation)(t.items);if(e.length>0&&r.length>0){let a={success:!0};n&&(a=await this.printKOTCancellation({...t,items:e},{...i,windowsPrinterName:i.kitchenPrinterName||i.windowsPrinterName,skipMultiKitchenSplit:!0}),await new Promise(t=>setTimeout(t,80)));let s={success:!0};return o&&(s=await this.printKOTCancellation({...t,items:r},{...i,windowsPrinterName:i.tandoorPrinterName,skipMultiKitchenSplit:!0})),{success:a.success||s.success,message:"Cancellation sent to Normal & Tandoor kitchens"}}if(r.length>0&&o)return this.printKOTCancellation({...t,items:r},{...i,windowsPrinterName:i.tandoorPrinterName,skipMultiKitchenSplit:!0});if(e.length>0&&n)return this.printKOTCancellation({...t,items:e},{...i,windowsPrinterName:i.kitchenPrinterName||i.windowsPrinterName,skipMultiKitchenSplit:!0})}return await this.enqueuePrint(async()=>{let r=e?.windowsPrinterName!==void 0?e.windowsPrinterName:i.kitchenPrinterName||i.windowsPrinterName||"";try{if(window.electronAPI?.isElectron){let e=`
            <div style="font-family: monospace; text-align: center; color: red; padding: 4mm;">
              <h2 style="margin: 0; font-size: 18px; border-bottom: 2px solid red; padding-bottom: 4px;">*** CANCELLED ORDER ***</h2>
              <h3 style="margin: 4px 0; color: #000;">DO NOT PREPARE</h3>
              <p style="font-size: 14px; margin: 4px 0;"><strong>TABLE: ${t.tableNumber} | Order: ${t.id}</strong></p>
              <div style="border-top: 1px dashed #000; margin: 6px 0;"></div>
              ${(t.items||[]).map(t=>`<div style="display: flex; justify-content: space-between; font-weight: bold; margin: 3px 0;"><span>CANCELLED: ${t.name}</span><span>${t.quantity}\xd7</span></div>`).join("")}
              <div style="border-top: 2px solid red; margin: 6px 0;"></div>
              <p style="font-weight: bold; margin: 4px 0;">DISREGARD PREVIOUS KOT</p>
            </div>
          `;return{success:await d.printHtml(e,i.paperWidth,r,"NormalKitchen")}}if("windows-spooler"===i.engine&&r&&r.trim()){let e=new u(i.paperWidth),n=[];for(let i of(n.push(e.center("*** CANCELLED ORDER ***")),n.push(e.center("!!! DO NOT PREPARE !!!")),n.push(e.divider("=")),n.push(e.leftRight(`Order: ${t.id}`,new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}))),n.push(e.center(`TABLE: ${t.tableNumber}`)),n.push(e.divider("-")),t.items||[]))n.push(...e.formatKOTItemRow(`CANCEL: ${i.name}`,i.quantity,"VOID / CANCEL"));return n.push(e.divider("=")),n.push(e.center("*** DISREGARD PREVIOUS KOT ***")),n.push("\r\n\r\n\r\n"),await (0,v.printSilentViaWindows)(n.join("\r\n"),r)}let e=`
          <div style="font-family: monospace; text-align: center; color: red; padding: 4mm;">
            <h2 style="margin: 0; font-size: 18px; border-bottom: 2px solid red; padding-bottom: 4px;">*** CANCELLED ORDER ***</h2>
            <h3 style="margin: 4px 0; color: #000;">DO NOT PREPARE</h3>
            <p style="font-size: 14px; margin: 4px 0;"><strong>TABLE: ${t.tableNumber} | Order: ${t.id}</strong></p>
            <div style="border-top: 1px dashed #000; margin: 6px 0;"></div>
            ${(t.items||[]).map(t=>`<div style="display: flex; justify-content: space-between; font-weight: bold; margin: 3px 0;"><span>CANCELLED: ${t.name}</span><span>${t.quantity}\xd7</span></div>`).join("")}
            <div style="border-top: 2px solid red; margin: 6px 0;"></div>
            <p style="font-weight: bold; margin: 4px 0;">DISREGARD PREVIOUS KOT</p>
          </div>
        `;return{success:await d.printHtml(e,i.paperWidth,r,"NormalKitchen")}}catch(t){return console.warn("KOT Cancellation print error:",t?.message||t),{success:!1,message:t?.message||"Cancellation print failed"}}})}static async printCustomerBill(t,e,i=!1,n){let o=await this.enqueuePrint(async()=>{let o={...r(n),...n};if(!(n?.frontDeskPrinterEnabled!==void 0?!!n.frontDeskPrinterEnabled:!1!==o.frontDeskPrinterEnabled))return{success:!1,message:"Front Desk printer is toggled OFF in settings."};let a=n?.windowsPrinterName!==void 0?n.windowsPrinterName:o.frontDeskPrinterName||o.windowsPrinterName||"";try{if(window.electronAPI?.isElectron){let r=await b.renderCustomerBillHtml(t,e,o,i);return{success:await d.printHtml(r,o.paperWidth,a,"FrontDesk")}}if("windows-spooler"===o.engine&&!o.upiId&&a&&a.trim()){let r=new u(o.paperWidth),n=(t.items||[]).filter(t=>!t.isVoided),s=new Map;for(let t of n){let e=`${void 0!==t.id?t.id:""}_${(t.name||"").toLowerCase().trim()}_${t.price}`,i=s.get(e);i?i.quantity+=Number(t.quantity)||1:s.set(e,{id:t.id,name:t.name,quantity:Number(t.quantity)||1,price:Number(t.price)||0})}let l=Array.from(s.values()),d=l.reduce((t,e)=>t+e.quantity,0),{isTaxExempt:h,subtotal:m,discount:f,packingCharge:g,taxAmount:b,finalGrandTotal:w,roundOff:y}=p(t,l),x=void 0!==e.gstin?String(e.gstin).trim():String(o.gstin||"").trim(),N=void 0!==e.fssai?String(e.fssai).trim():String(o.fssai||"").trim(),P=[];P.push(r.center(c({gstin:x,taxAmount:b,isDuplicate:i}))),P.push(r.center(e.name||"Hotel POS")),e.address&&P.push(r.center(e.address)),e.phone&&P.push(r.center(`Tel: ${e.phone}`)),x&&P.push(r.center(`GSTIN: ${x}`)),N&&P.push(r.center(`FSSAI: ${N}`));let E=!!(t.isMerged||Array.isArray(t.kotBatches)&&t.kotBatches.length>1||t.totalRounds&&t.totalRounds>1||Array.isArray(t.items)&&t.items.some(t=>(t.batchNumber||1)>1)),$=Array.isArray(t.items)&&t.items.length>0?Math.max(...t.items.map(t=>t.batchNumber||1)):1,T=t.totalRounds||(Array.isArray(t.kotBatches)&&t.kotBatches.length>1?t.kotBatches.length:Math.max($,E?2:1));E&&P.push(r.center(`[Merged Bill: ${T} Rounds]`)),P.push(r.divider("-"));let R=new Date(t.createdAt).toLocaleDateString(),A=new Date(t.createdAt).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});t.invoiceNo?(P.push(r.leftRight(`Invoice: #${t.invoiceNo}`,R)),P.push(r.leftRight(`Order ID: ${t.id}`,A))):P.push(r.leftRight(`Order ID: ${t.id}`,`${R} ${A}`));let I=t.tableNumber.toLowerCase().includes("takeaway")?t.tokenNumber?`Type: Takeaway (#${t.tokenNumber})`:"Type: Takeaway":`Table: ${t.tableNumber}`,C=t.waiterName?`Waiter: ${t.waiterName}`:"";for(let e of(P.push(r.leftRight(I,C)),t.customerName&&"guest"!==t.customerName.toLowerCase()&&P.push(r.leftRight(`Customer: ${t.customerName}`,"")),E&&P.push(r.leftRight(`Rounds: ${T} (Combined)`,`Items: ${d}`)),P.push(r.divider("-")),"58mm"===o.paperWidth||32===r.width?P.push(r.leftRight("RATE      QTY","AMOUNT")):P.push("ITEM".padEnd(25," ")+"RATE".padStart(8," ")+"QTY".padStart(5," ")+"AMOUNT".padStart(10," ")),P.push(r.divider("-")),l)){let t=Number(e.price)||0,i=h?t:Math.round(t/1.05*100)/100,n=Math.round(i*e.quantity*100)/100;P.push(...r.formatItemRow(e.name,e.quantity,i,n))}P.push(r.divider("-")),P.push(r.leftRight("Subtotal:",`Rs.${m.toFixed(2)}`)),f>0&&P.push(r.leftRight("Discount:",`-Rs.${f.toFixed(2)}`)),g>0&&P.push(r.leftRight("Takeaway Packing (5%):",`+Rs.${g.toFixed(2)}`)),b>0&&(P.push(r.leftRight("GST (5%):",`+Rs.${b.toFixed(2)}`)),P.push(r.leftRight("  CGST (2.5%):",`Rs.${(b/2).toFixed(2)}`)),P.push(r.leftRight("  SGST (2.5%):",`Rs.${(b/2).toFixed(2)}`)));let S=y<0?"Less: Round Off:":y>0?"Add: Round Off:":"Less: Round Off:",O=0===y?"Rs.0.00":y<0?`-Rs.${Math.abs(y).toFixed(2)}`:`+Rs.${y.toFixed(2)}`;P.push(r.leftRight(S,O)),P.push(r.divider("=")),P.push(r.leftRight("NET TOTAL:",`Rs.${w.toFixed(2)}`)),P.push(r.divider("-")),o.upiId&&P.push(r.center(`UPI ID: ${o.upiId}`)),P.push(r.center(o.footerMessage||"Thank you! Visit us again!")),P.push("\r\n\r\n");let k=await (0,v.printSilentViaWindows)(P.join("\r\n"),a);if(k.success)return k;console.warn("Direct Windows spooler message:",k.message,"- falling back to Universal Print")}if("bluetooth"===o.engine){let r=new h(o).buildCustomerBill(t,e,i);return await y.print(r),{success:!0}}if("usb"===o.engine){let r=new h(o).buildCustomerBill(t,e,i);return await x.print(r),{success:!0}}let r=await b.renderCustomerBillHtml(t,e,o,i);return{success:await d.printHtml(r,o.paperWidth,a,"FrontDesk")}}catch(r){if(console.warn("Print error:",r.message||r),"windows-spooler"===o.engine)return{success:!1,message:r.message||"Windows direct print failed"};try{let r=await b.renderCustomerBillHtml(t,e,o,i);return{success:await d.printHtml(r,o.paperWidth,a,"FrontDesk"),message:"Printed via Universal Print"}}catch(t){return{success:!1,message:t.message||"Print failed"}}}});return o?.success&&t?.id&&s(t.id,t.totalRounds||1),o}static async printZReport(t,e,i){return await this.enqueuePrint(async()=>{let n={...r(i),...i},o=i?.windowsPrinterName!==void 0?i.windowsPrinterName:n.frontDeskPrinterName||n.windowsPrinterName||"";try{if(window.electronAPI?.isElectron){let i=b.renderZReportHtml(t,e,n.paperWidth);return{success:await d.printHtml(i,n.paperWidth,o,"FrontDesk")}}if("bluetooth"===n.engine){let i=new h(n).buildZReport(t,e);return await y.print(i),{success:!0}}if("usb"===n.engine){let i=new h(n).buildZReport(t,e);return await x.print(i),{success:!0}}let i=b.renderZReportHtml(t,e,n.paperWidth);return{success:await d.printHtml(i,n.paperWidth,o,"FrontDesk")}}catch(i){console.warn("Direct printer failed, fallback to Universal Print:",i);try{let i=b.renderZReportHtml(t,e,n.paperWidth);return{success:await d.printHtml(i,n.paperWidth,o,"FrontDesk"),message:"Printed via Universal Print (Fallback)"}}catch(t){return{success:!1,message:t.message||"Print failed"}}}})}static async printKOTAndBill(t,e,i,r){try{let n=await this.printKOT(t,!1,r);await new Promise(t=>setTimeout(t,150));let o=await this.printCustomerBill(e,i,!1,r);return{success:n.success&&o.success,message:"KOT and Bill printed separately"}}catch(t){return console.error("Error printing both KOT and Bill:",t),{success:!1,message:t.message||"Failed to print KOT and Bill"}}}static async printFrontDeskOrder(t,e,i,n){let o={...r(n),...n},a=n?.windowsPrinterName!==void 0?n.windowsPrinterName:o.frontDeskPrinterName||o.windowsPrinterName||"",s=o.frontDeskPrintMode||"kot_and_bill",l={...o,windowsPrinterName:a};return"kot_and_bill"===s?this.printKOTAndBill(e,t,i,l):this.printCustomerBill(t,i,!1,l)}static async printTestReceipt(t="Hotel POS",e,i="TEST"){let r=i.toUpperCase().includes("TANDOOR"),n=i.toUpperCase().includes("NORMAL")||i.toUpperCase().includes("KITCHEN"),o={id:"TEST-"+Date.now(),batchNumber:1,timestamp:Date.now(),orderId:"TEST-001",tableNumber:i,type:"NEW",kitchenStation:r?"Tandoor":n?"Normal":"All",items:[{name:`${i} Printer OK`,quantity:1,notes:`${t} Alignment Test`},{name:"Paper Cutter Test",quantity:1,notes:"Auto-cut check"}]};return this.printKOT(o,!1,{...e,skipMultiKitchenSplit:!0})}static async getDevicePrinters(){let e=new Set;if(window.electronAPI?.getPrinters)try{let t=await window.electronAPI.getPrinters();Array.isArray(t)&&t.length>0&&t.forEach(t=>{let i="string"==typeof t?t:t?.name||t?.displayName;i&&"string"==typeof i&&i.trim()&&e.add(i.trim())})}catch(t){console.warn("Failed querying Electron printers:",t)}if(0===e.size)try{let{getInstalledWindowsPrinters:i}=await t.A(66230),r=await i();Array.isArray(r)&&r.length>0&&r.forEach(t=>{t&&t.trim()&&e.add(t.trim())})}catch{}return 0===e.size?["POS-80","POS-58","Thermal Receipt Printer","EPSON TM-T82 Receipt","TVS RP 3160 STAR","Everycom 80mm Series","Xprinter XP-80C","Microsoft Print to PDF"]:Array.from(e)}}t.s(["PrinterService",0,R],34319)}]);