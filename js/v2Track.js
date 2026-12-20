/**
 * Face tracking and colour tiles of Edge Pulse V2 (edge_face.js), so that its pulse models can be run
 * offline on the saved numbers. Unchanged except that the full-image face detector is left out: the
 * face position comes from the face landmarker of this study, passed to update() as [x, y, size].
 *
 * The eight-point tracker was trained on MCD-rPPG by K. Egorov et al., "Gaze into the Heart", ACM Multimedia
 * 2025, https://doi.org/10.1145/3746027.3758255, CC BY 4.0. The pulse models are not part of this page.
 */
export const EdgeFace = (() => {
// The detector scans scaled images with OpenCV's 24x24 frontal-face cascade.
// Summed-area tables keep the work per weak classifier independent of face size.
// Lightweight localizer. The embedded int8 filters expand once per page.
function unpackFace(params){
  return params.map(layer=>{
    const bytes=atob(layer.w), channels=layer.bias.length;
    const weights=new Float32Array(bytes.length);
    for(let i=0;i<weights.length;i++){
      const b=bytes.charCodeAt(i);
      weights[i]=(b>127?b-256:b)*layer.scale[i%channels];
    }
    return {weights,bias:Float32Array.from(layer.bias)};
  });
}
const ALIGN=unpackFace([{"w":"GskHf5cYFIGP3e4/gQItKIH39FUIBixdVVdWCA74Y5oUf3/TAX9DXetWP9M10WVMV+O85BgBgfEondjqbyewSeWuzJc5BfKe","scale":[0.006527485325932503,0.014114052057266235,0.005950191989541054,0.006942796986550093,0.006974922027438879,0.005907480604946613,0.0037993488367646933,0.005304606165736914],"bias":[0.11529821157455444,-0.26037830114364624,0.8257594704627991,0.36779794096946716,0.3554746210575104,-0.4009546637535095,0.4989543557167053,-0.03237763047218323]},{"w":"GQIAnb5C591BH9bHIc8W50Hv99Pf5hkD3i0FT6H7uyP1LaxRHRAu5iUYEwjaAu0v+vOzxArb4+0JM/YhJAwNTssN/98b++ru+O4BLekFz/8O2vIpEC7r1zFDuegOEzbuIDEZ2ORR26xN+Ym/Ps/21DL4Au6ss/c1gQPNZ4bd9lIJ7e/oF8sW6hhGnQmN3hr1IdKbudwhNNghDPRJ3xknBPVUMO/ct1Urtd44etjouePsH1MuwB0J/+dx+N4Z3/gg4mUc3fsOz74p0tPBPQ796PsAzxS92OITBqjUNovb/Bz6Ai7bHa/oFBEO3vq44SHmIuS9taUzJOIsBf4zBikaF/VBB9r42x/k2M4g8Jre0BTNKGkfzNbYLQNGSdgXxBvy9h3nlzwi99b6DznhAs0DuPH5k+z57iAkK//DMvkUzxobBYTnDe4CE/I93PkDxqZJyuK65PvDLrMBB/4DORZKQAkOyMfkEf3X9EPEFfjkrwUNEYEi6xn3FS1XHfnf8Q70BEc4wnFtsMcS1Bq+RYHayN/1gQ0ErPxil1UPfwfLAgItT9CSH7XXHpYJtQscvxlmNszX1S4+UIEYyd4b1NFQK/VCAMm900LavCz8dR0I8uU5J88Mnur4HAtCEM/67jIG2Dkt+isg0fPxuNDhP6PTt/jH0DH1te1TtP7fLEHw/csrNPCvI6PpO8kpxzASx947GgLm02Q/DtsgwfYM4AIeZwJGEeXM8lHj8yi0S0Ic6hj8ID/c68YEWCBmKr0B2wvxGwIC9Pok8fve62kQ6PKOwewRzPn1+OL/TR33zl76/yEAHPz11/yk5ds8ufUW2aNeresg/ySmPNzA1+0hvtbrKPclmvrc27zuOPXy/vzf5u0HFCfQxgMU6MI08vYK8fv0+gUAiO5k4SOvvn336LWB2sDZrCYG3OVRSwwEVXivOtbz+OmH262V/wEUC+0W2a5/DLdBwPfiPY2BpgZKmQgdAbtVDPLt0eQGFUMmB0Qr5NP1F+3Bud0Jucct+Mr0+R/U6BX3z8KBEgHM0RTyDqHG8efbACPk7flaCy0sRH/kFO0P/filH7+dBSX8FTgR4/1UNeQTtuEFBdq+gfRrlvDrCbIR0+UIwOzy5lXiMwT4/9IV7/rc284SEscHNdP84v7H","scale":[0.0029733870178461075,0.0033377879299223423,0.0027142183389514685,0.001494216383434832,0.002504324773326516,0.002629898488521576,0.0024795758072286844,0.0028653880581259727,0.0033018968533724546,0.003413459751754999,0.002421661978587508,0.002729580271989107],"bias":[0.6895630359649658,0.9282866716384888,1.0752979516983032,-0.4976784586906433,-0.019934002310037613,-0.6738254427909851,1.062232494354248,1.160239577293396,0.034780353307724,1.544973611831665,0.6845569610595703,0.07688093930482864]},{"w":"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","scale":[0.0030912032816559076,0.0029004188254475594,0.00304480642080307,0.002593871671706438,0.00315638049505651,0.002637069672346115,0.002360573038458824,0.0028189290314912796,0.002617250196635723,0.00292335357517004,0.0027608235832303762,0.0022265170700848103,0.002801713068038225,0.003437992185354233,0.002137622097507119,0.0035732395481318235],"bias":[-0.26238399744033813,1.3736228942871094,1.506209373474121,-0.2557597756385803,0.9782009720802307,0.16647818684577942,0.49566566944122314,1.0843191146850586,0.03914538025856018,0.05487395450472832,0.04261679947376251,-0.8961800336837769,-0.31187039613723755,0.6789049506187439,3.304504156112671,1.0654709339141846]},{"w":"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","scale":[0.003154757898300886,0.0028449855744838715,0.0020494379568845034,0.0033271543215960264,0.002616333309561014,0.0020824342500418425,0.0032109739258885384,0.00233378354460001,0.002690882422029972,0.003385373158380389,0.0033139653969556093,0.003316611750051379,0.002199964364990592,0.005039806477725506,0.002408037893474102,0.0032417546026408672,0.003487606067210436,0.0027616044972091913,0.004393233451992273,0.002946478081867099,0.0016351586673408747,0.002074897289276123,0.002215418964624405,0.002072133356705308],"bias":[1.0400583744049072,1.137770175933838,0.1359398365020752,0.48513317108154297,0.7480723857879639,-0.3209769129753113,1.5915583372116089,0.31621935963630676,0.5516526103019714,-0.21015387773513794,0.6725805401802063,0.7387630343437195,0.9165160655975342,0.20110751688480377,0.14560744166374207,0.8746334314346313,1.135347843170166,0.9021803140640259,0.6472852230072021,0.6315551996231079,0.986382246017456,0.7853174209594727,0.4894763231277466,1.4433133602142334]},{"w":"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","scale":[0.00248670089058578,0.0033909035846590996,0.0017792839789763093,0.002672734670341015,0.0009975327411666512,0.0019005800131708384,0.001259162905625999,0.0023405971005558968,0.0011383986566215754,0.001119936816394329,0.000988694024272263,0.002458468545228243,0.0009897206909954548,0.0027675891760736704,0.0021091140806674957,0.0026210318319499493,0.0015790533507242799,0.0009528006776235998,0.0010677487589418888,0.0012211799621582031,0.0009961585747078061,0.0018121220637112856,0.0009448504424653947,0.0013780570589005947,0.001739384839311242,0.0009868359193205833,0.0013719414127990603,0.0010859478497877717,0.0008733339491300285,0.0009896717965602875,0.0033712524455040693,0.0009708657162263989,0.0009341276600025594,0.00237579015083611,0.0009170715347863734,0.0009710798622108996,0.001453226781450212,0.0014506167499348521,0.0019039366161450744,0.0025364889297634363,0.0010090474970638752,0.0010234587825834751,0.001856979331932962,0.000924309657420963,0.0013700586277991533,0.002361005637794733,0.0009985852520912886,0.0011129576014354825],"bias":[-0.016901787370443344,0.0934862494468689,0.037805888801813126,0.050218481570482254,0.054025713354349136,0.08941742032766342,-0.003445262089371681,0.13185656070709229,0.18444012105464935,0.03065304085612297,-0.07218056917190552,0.06730633974075317,-0.0693436786532402,0.18958619236946106,0.08670235425233841,-0.0035452772863209248,0.062087204307317734,0.011075388640165329,0.02124032936990261,0.020169060677289963,0.03852813318371773,0.0977044403553009,-0.022018849849700928,0.04825645685195923,0.11469101905822754,-0.0044281925074756145,-0.056343916803598404,0.0528339184820652,-0.008172380737960339,-0.010309248231351376,0.11641863733530045,0.07147366553544998,0.004855001345276833,0.08396969735622406,-0.1212620884180069,-0.025130432099103928,0.03650825098156929,0.017736518755555153,0.11898170411586761,0.1172996535897255,-0.022938912734389305,-0.037711530923843384,-0.003275894559919834,-0.004488592967391014,0.02008642628788948,-0.03855795040726662,0.019081559032201767,0.01834425888955593]},{"w":"HabL1h3Hp778vEWUngKwD38O/yi9KtD0nvv1FxL1rkf2fCA2XHgLYwD1DOUNf1ZlEXwyI9j0JyL06iMn0CMEy0k9gRnpYGbTvsiuptg838LNnkhT/hOjshgpy3/mQfzr8Vz+ypjvEpoQ4MwYLeYW7TuWElTJ+gh/0YH+BappPX/7npVdd3+t+QjGAn+Y4AqNyYEAQdIdtWH960eYbWqB+EnXTvlI4IpNsA8ku1tROzY1wS/dBuoJW97+Af2Y2OolBSLL9Kb8+yz43qc0Qdjk4imr7eYjQFEgNEKzzPb4rNUKAo3stvijCaTs3cSntCoAvTYl8k5+7oysIvRGAxI4sBgq5K/ItIyku5oW75kLuUm0j1sz3uQuOvin9OU2kgrs/zco5wv6005q1qUT1Mar9KAD85Spyr6779YrDIwCyIGv8hFJ6B4tVspLBi8ooSE9OT/v+CVarQfByfbxDjDJSn9hCpr1qacbKtwaWhzBLpzlOR8mQQEqlu/nB6/H8ffk9dAD2yjQA+zEDxaKL/7G3q+FQAIQDP7y0bna74H3DACr84ECDOGsCPjMVKjxJi0WgUqxT8TW+8Wk/hQRWAvh88nW3CW5QWz8UZY4x0EIEvva99Ps4rEZctDbzQInwFj9XcYDq88Enr0N99NCE1QjmEEFWe5b4TIKSK+4A2EODyI0JlAjGDkKG2YjFT7aFJDCNElZkQeyRUWcQ9S4AEfC+r6vexMeTkRYwkIN9EE7GB8M1sMpZxMoVBLOKDMUJzutMG4QgVxdKlcWRw5UvUT5Hw6ZBOI2QiGTTMFR5RnJQ7+bHtj51aI5OL0gARU27fkm7+Z4EVMPuxYvyVBg1RnnFtwVwNoSMD/eZulEsCySD5w15XTMEEP1IKcGPgzT7bwWvucf/sg7Q6clOxL3RVR/M+rRxbYS0xit9MvPUOfSsPUkrwLHlvNmOWP23rWWXpoettgDJqsLrgn43+oTmBG0s5J/KeQVQgrhWR7V/RGkLuzeNPLZ3aYNEHI/jckG+TSjPsy84iA1Oa4BRNevO1XZOPvFlhaweCBAry8oHgklDAXnIlIG3EGkLOLp2CjzD7gM","scale":[0.0018860535928979516,0.0011774757876992226,0.0012955687707290053,0.0016032373532652855,0.0012401790590956807,0.0011954773217439651,0.0012870758073404431,0.0009719764930196106,0.0016014003194868565,0.0013126892736181617,0.0013699294067919254,0.0012925162445753813,0.0013221927220001817,0.0011125082382932305,0.0014423117972910404,0.0011858788784593344,0.007890353910624981],"bias":[-0.06862884759902954,-0.1245460957288742,-0.059347640722990036,0.013114921748638153,0.008256878703832626,-0.02999596670269966,-0.0552164725959301,0.0071703651919960976,0.05070678889751434,-0.01300514955073595,-0.012110521085560322,-0.010225579142570496,0.07187707722187042,0.07525124400854111,0.09513760358095169,0.08062990754842758,-0.05793658643960953]}]);

function alignNet(input){
  let x=input,width=32,channels=1;
  for(let l=0;l<4;l++){
    const {weights,bias}=ALIGN[l], out=bias.length, next=width/2;
    const result=new Float32Array(next*next*out);
    let start=0;
    for(let j=0;j<width;j+=2) for(let i=0;i<width;i+=2){
      result.set(bias,start);
      for(let v=-1;v<=1;v++) for(let u=-1;u<=1;u++){
        if(j+v<0||i+u<0)continue;
        let w=((v+1)*3+u+1)*channels*out;
        const offset=((j+v)*width+i+u)*channels;
        for(let c=0;c<channels;c++){
          const value=x[offset+c];
          if(value===0){w+=out;continue;}
          for(let k=0;k<out;k++)result[start+k]+=value*weights[w++];
        }
      }
      for(let k=0;k<out;k++)if(result[start+k]<0)result[start+k]=0;
      start+=out;
    }
    channels=out;width=next;x=result;
  }
  // PyTorch's linear head expects channels first.
  const flat=new Float32Array(96);
  for(let i=0;i<96;i++)flat[(i%24)*4+(i/24|0)]=x[i];
  x=flat;
  for(let l=4;l<=5;l++){
    const {weights,bias}=ALIGN[l],y=bias.slice(0);
    for(let i=0;i<x.length;i++)for(let j=0;j<y.length;j++)y[j]+=x[i]*weights[i*y.length+j];
    if(l===4)for(let j=0;j<y.length;j++)y[j]=Math.max(0,y[j]);
    x=y;
  }
  return x;
}

function grayAt(frame,x,y){
  const w=frame.width,d=frame.data;
  const i=(Math.max(0,Math.min(frame.height-1,y|0))*w+Math.max(0,Math.min(w-1,x|0)))*4;
  return .299*d[i]+.587*d[i+1]+.114*d[i+2];
}
function locate(frame,cx,cy,size){
  const span=size*1.35,step=span/32,off=.24*step;
  const input=new Float32Array(1024);
  let mean=0,varsum=0;
  for(let j=0;j<32;j++)for(let i=0;i<32;i++){
    const x=cx+(i-15.5)*step,y=cy+(j-15.5)*step;
    const v=.25*(grayAt(frame,x-off,y-off)+grayAt(frame,x+off,y-off)+grayAt(frame,x-off,y+off)+grayAt(frame,x+off,y+off));
    input[j*32+i]=v;
    mean+=v;varsum+=v*v;
  }
  mean/=1024;
  const sd=Math.sqrt(Math.max(0,varsum/1024-mean*mean));
  if(sd<7)return null;
  for(let k=0;k<input.length;k++)input[k]=Math.max(-3,Math.min(3,(input[k]-mean)/Math.max(10,sd)));
  const out=alignNet(input);
  if(out[16]<.85)return null;
  const p=[];
  for(let k=0;k<16;k+=2)p.push([cx+out[k]*span/4,cy+out[k+1]*span/4]);
  const s=distance(p[0],p[1]),eyes=distance(p[2],p[3]);
  if(s<.65*size||s>1.39*size||eyes<.21*s||eyes>.55*s||p[3][0]<=p[2][0]||
     p[1][1]-p[0][1]<.72*s||distance(p[5],p[6])<.28*s)return null;
  return p;
}
function distance(a,b){return Math.hypot(a[0]-b[0],a[1]-b[1]);}
function midpoint(a,b){return [(a[0]+b[0])*.5,(a[1]+b[1])*.5];}

// Follow translation between landmark updates. The eyes and nose vote on
// displacement so a single blink does not move every tile.
function motion(prev,frame,p,size){
  const sampleStep=Math.max(1,Math.round(size/64));
  const offsets=[];
  for(const k of [2,3,7]){
    const x=Math.round(p[k][0]),y=Math.round(p[k][1]),patch=[];
    for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++)
      patch.push(grayAt(prev,x+i*sampleStep,y+j*sampleStep));
    const cost=function(dx,dy){
      let m=0,q=0,t=0;
      for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++){
        const d=grayAt(frame,x+dx+i*sampleStep,y+dy+j*sampleStep)-patch[t++];
        q+=d*d;m+=d;
      }
      return Math.max(0,q-m*m/81);
    };
    let dx=0,dy=0,best=cost(0,0);
    for(let step=2*sampleStep;step>=1;step=Math.floor(step/2)){
      const xx=dx,yy=dy;
      for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++){
        if(!u&&!v)continue;
        const a=xx+u*step,b=yy+v*step,c=cost(a,b);
        if(c<best){best=c;dx=a;dy=b;}
      }
    }
    const sub=function(a,b){
      return Math.max(-.5,Math.min(.5,(a-b)/(2*Math.max(1,a+b-2*best))));
    };
    offsets.push([dx+sub(cost(dx-1,dy),cost(dx+1,dy)),dy+sub(cost(dx,dy-1),cost(dx,dy+1))]);
  }
  const median=(a,b,c)=>a+b+c-Math.min(a,b,c)-Math.max(a,b,c);
  const dx=median(offsets[0][0],offsets[1][0],offsets[2][0]);
  const dy=median(offsets[0][1],offsets[1][1],offsets[2][1]);
  return p.map(([x,y])=>[x+dx,y+dy]);
}

class FaceTrack {
  constructor(){this.reset();}
  reset(){
    this.points=null;this.locked=null;this.prev=null;this.lastGood=-Infinity;
    this.next=0;this.seed=null;this.multiple=false;this.lastCheck=-Infinity;
  }
  confirm(boxes,frame,time){
    // Classify candidate crops before accepting weaker cascade hits. A worker
    // result is always checked against the current image, never a stale crop.
    const valid=boxes.filter(([x,y,s])=>locate(frame,x+s*.5,y+s*.52,s*.94));
    if(valid.length>1){
      this.reset();this.multiple=true;return;
    }
    this.multiple=false;
    if(!valid.length)return;
    const [x,y,s]=valid[0];
    if(this.points&&distance([x+s/2,y+s/2],midpoint(this.points[0],this.points[1]))>.42*s){
      this.reset();return;
    }
    this.lastCheck=time;
    if(!this.points)this.seed=valid[0];
  }
  step(frame,time){
    if(this.multiple)return null;
    if(time-this.lastCheck>6){this.reset();return null;}
    let p=this.points;
    if(!p&&!this.seed)return null;
    if(p&&this.prev)p=motion(this.prev,frame,p,distance(p[0],p[1]));
    this.prev=frame;
    if(!p||time>=this.next){
      const s=p?distance(p[0],p[1]):this.seed[2]*.94;
      const c=p?midpoint(p[0],p[1]):[this.seed[0]+this.seed[2]*.5,this.seed[1]+this.seed[2]*.52];
      const fresh=locate(frame,c[0],c[1],s);
      this.seed=null;
      this.next=time+.08;
      if(fresh){
        this.lastGood=time;
        if(!p)p=fresh;
        else {
          const delta=distance(midpoint(fresh[0],fresh[1]),c)/s;
          const gain=Math.max(.13,Math.min(.8,delta*7));
          p=p.map((pt,i)=>pt.map((v,j)=>v+gain*(fresh[i][j]-v)));
        }
      }
    }
    if(!p||time-this.lastGood>.34){this.reset();return null;}
    this.points=p;
    // Sub-pixel landmark noise can modulate a patch more than the pulse.
    // Hold a stable sampling grid until the face actually moves.
    if(!this.locked)this.locked=p;
    const shift=Math.max(...[4,5,6].map(k=>distance(this.locked[k],p[k])))/distance(p[0],p[1]);
    if(shift>.042){
      const gain=shift>.07?.94:.82;
      this.locked=p.map((point,i)=>point.map((v,j)=>this.locked[i][j]*(1-gain)+v*gain));
    }
    return regions(this.locked);
  }
}

function regions(p){
  const size=distance(p[0],p[1]);
  const angle=.55*Math.atan2(p[3][1]-p[2][1],p[3][0]-p[2][0])+
              .45*Math.atan2(p[0][0]-p[1][0],p[1][1]-p[0][1]);
  const cos=Math.cos(angle),sin=Math.sin(angle);
  const list=[];
  // Each region has its own center and width. Pull cheeks slightly inward.
  for(let k=4;k<7;k++){
    const brow=k===4;
    const width=brow?Math.min(.56*size,.98*distance(p[5],p[6])):
                    Math.max(.10*size,Math.min(.25*size,.91*distance(p[k],p[7])));
    const height=(brow?.155:.224)*size,ny=brow?2:3;
    const x=brow?p[k][0]:p[k][0]*.94+p[7][0]*.06;
    const y=brow?p[k][1]:p[k][1]*.94+p[7][1]*.06+.014*size;
    for(let j=0;j<ny;j++)for(let i=0;i<4;i++){
      const a=(i/4-.5)*width,b=(j/ny-.5)*height;
      list.push([x+cos*a-sin*b,y+sin*a+cos*b,cos*width/4,sin*width/4,-sin*height/ny,cos*height/ny]);
    }
  }
  return list;
}

// Uniform subpixel sampling prevents a one-pixel box change from replacing a
// whole edge of a tile at once. Keep the same sample count as the face moves.
function alignedMeans(frame,tiles){
  const {width:w,height:h,data:d}=frame;
  const out=new Float32Array(96);
  let k=0;
  for(const [x,y,ux,uy,vx,vy] of tiles){
    let r=0,g=0,b=0;
    const nx=k<24?16:10,ny=10;
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
      const a=(i+.5)/nx,f=(j+.5)/ny;
      const u=x+a*ux+f*vx-.5,v=y+a*uy+f*vy-.5;
      if(u<0||v<0||u>=w-1||v>=h-1)return null;
      const m=u|0,n=v|0,t=u-m,q=v-n;
      const idx=(m+n*w)*4,next=idx+4*w;
      const aa=(1-t)*(1-q),ab=t*(1-q),ba=(1-t)*q,bb=t*q;
      r+=d[idx]*aa+d[idx+4]*ab+d[next]*ba+d[next+4]*bb;
      g+=d[idx+1]*aa+d[idx+5]*ab+d[next+1]*ba+d[next+5]*bb;
      b+=d[idx+2]*aa+d[idx+6]*ab+d[next+2]*ba+d[next+6]*bb;
    }
    const divisor=nx*ny*255;
    out[k++]=r/divisor;out[k++]=g/divisor;out[k++]=b/divisor;
  }
  return out;
}
// Standalone synchronous path. Input is tightly packed RGBA and seconds.
// Each update owns the previous image until the next call.
class EdgeFace {
  constructor(){
    this.track=new FaceTrack();
    this.reset();
  }
  reset(){
    this.track.reset();
    this.last=null;
    this.next=-Infinity;
    this.valid=false;
  }
  update(data,width,height,time,box){
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<40||height<40||
       !Number.isFinite(time)||!ArrayBuffer.isView(data)||data.BYTES_PER_ELEMENT!==1||
       data.length!==width*height*4){
      this.reset();
      throw new TypeError('Expected packed RGBA bytes, width, height and time in seconds');
    }
    if(this.last!==null&&(time<=this.last||time-this.last>.2||this.width!==width||this.height!==height))this.reset();
    this.width=width;this.height=height;this.last=time;
    const frame={data,width,height};
    if(time>=this.next){
      this.next=time+(this.track.points?1.6:.4);
      this.track.confirm(box?[box]:[],frame,time);
    }
    const tiles=this.track.step(frame,time);
    // Cameras often reuse the same memory for each new frame.
    if(this.track.prev)this.track.prev={data:new Uint8Array(data),width,height};
    const rgb=tiles?alignedMeans(frame,tiles):null;
    if(!rgb){this.valid=false;return null;}
    const reset=!this.valid;
    this.valid=true;
    return {reset,rgb,tiles,landmarks:this.track.points.map(p=>p.slice())};
  }
}
return EdgeFace;

})();
