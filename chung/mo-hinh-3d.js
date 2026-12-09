(() => {
  'use strict';
  // Bộ đọc GLB tĩnh. Hình, màu và kết cấu nằm trong tệp, game không tải tài nguyên ngoài.
  const I = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
  const MAX_TRIANGLES = 120000;
  const SUPPORTED = new Set(['KHR_materials_unlit','EXT_texture_webp']);
  const VIEWS = {
    5120: [1, 'getInt8', 127], 5121: [1, 'getUint8', 255],
    5122: [2, 'getInt16', 32767], 5123: [2, 'getUint16', 65535],
    5125: [4, 'getUint32', 4294967295], 5126: [4, 'getFloat32']
  };
  const check = (ok, message) => { if (!ok) throw new Error(message || 'Tệp GLB bị lỗi hoặc thiếu dữ liệu.'); };

  function mul(a,b) {
    const m = new Float32Array(16);
    for (let c=0;c<16;c+=4) for (let r=0;r<4;r++)
      m[c+r]=a[r]*b[c]+a[r+4]*b[c+1]+a[r+8]*b[c+2]+a[r+12]*b[c+3];
    return m;
  }

  function move(x,y,z) { const m=I.slice(); m[12]=x; m[13]=y; m[14]=z; return m; }
  function scale(x,y,z) { const m=I.slice(); m[0]=x; m[5]=y; m[10]=z; return m; }
  function yaw(a) { const c=Math.cos(a),s=Math.sin(a); return [c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]; }
  function pitch(a) { const c=Math.cos(a),s=Math.sin(a); return [1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]; }

  function nodeMatrix(node) {
    if (node.matrix) {
      check(node.matrix.length===16 && node.matrix.every(Number.isFinite));
      return node.matrix;
    }
    const [x,y,z,w]=node.rotation||[0,0,0,1], [a,b,c]=node.scale||[1,1,1], [u,v,t]=node.translation||[0,0,0];
    check([x,y,z,w,a,b,c,u,v,t].every(Number.isFinite));
    return [(1-2*y*y-2*z*z)*a,2*(x*y+z*w)*a,2*(x*z-y*w)*a,0,
      2*(x*y-z*w)*b,(1-2*x*x-2*z*z)*b,2*(y*z+x*w)*b,0,
      2*(x*z+y*w)*c,2*(y*z-x*w)*c,(1-2*x*x-2*y*y)*c,0,u,v,t,1];
  }

  function point(m,x,y,z) {
    return [m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],
      m[2]*x+m[6]*y+m[10]*z+m[14],m[3]*x+m[7]*y+m[11]*z+m[15]];
  }

  function view(f,width,height,a,p,eye) {
    const near=.12,far=90;
    const projection=[2*f/width,0,0,0, 0,2*f/height,0,0, 0,0,-(far+near)/(far-near),-1, 0,0,-2*far*near/(far-near),0];
    return mul(projection,mul(pitch(-p),mul(yaw(a),move(0,-eye,0))));
  }

  function unpack(bytes) {
    const d=new DataView(bytes);
    check(d.byteLength>=20 && d.getUint32(0,true)===0x46546c67 && d.getUint32(4,true)===2 &&
      d.getUint32(8,true)===bytes.byteLength,'Hãy chọn tệp .glb phiên bản 2 hợp lệ.');
    let doc,bin;
    for (let i=12;i<d.byteLength;) {
      check(i+8<=d.byteLength);
      const length=d.getUint32(i,true),type=d.getUint32(i+4,true),start=i+8;
      check(length%4===0 && start+length<=d.byteLength);
      if (type===0x4e4f534a && i===12) {
        check(length<=1024*1024,'Tệp GLB có quá nhiều chi tiết.');
        try { doc=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,start,length))); }
        catch { throw new Error('Tệp GLB có phần mô tả bị lỗi.'); }
      }
      if (type===0x004e4942 && !bin) bin=new DataView(bytes,start,length);
      i=start+length;
    }
    check(doc?.asset?.version==='2.0' && bin && doc.buffers?.length===1 && doc.buffers[0].uri==null &&
      doc.buffers[0].byteLength<=bin.byteLength,'Cần tệp GLB 2.0 có hình học nhúng sẵn.');
    check((doc.extensionsRequired||[]).every(ext=>SUPPORTED.has(ext)),
      'Tệp dùng phần mở rộng chưa hỗ trợ. Hãy xuất GLB không nén Draco, Meshopt hoặc KTX2.');
    return {doc,bin};
  }

  function describe(bytes) {
    const {doc,bin}=unpack(bytes);
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity],parts=[],path=new Set();
    let triangles=0, verticesSeen=0, nodesSeen=0;

    function bufferView(index) {
      const b=doc.bufferViews?.[index],start=b?.byteOffset??0;
      check(b?.buffer===0 && Number.isInteger(start) && Number.isInteger(b.byteLength) &&
        start>=0 && b.byteLength>=0 && start+b.byteLength<=doc.buffers[0].byteLength);
      return {start,length:b.byteLength,stride:b.byteStride};
    }

    function read(index,types,indices=false) {
      const a=doc.accessors?.[index];
      check(a && types.includes(a.type) && !a.sparse && Number.isInteger(a.count) && a.count>0 &&
        a.count<=MAX_TRIANGLES*3,'Lưới GLB không hợp lệ, quá nặng hoặc dùng dữ liệu sparse.');
      const components={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type], info=VIEWS[a.componentType];
      check(info && (!indices||[5121,5123,5125].includes(a.componentType)));
      const [size,method,divisor]=info,b=bufferView(a.bufferView),offset=a.byteOffset??0;
      const stride=b.stride??size*components;
      check(Number.isInteger(offset) && offset>=0 && Number.isInteger(stride) && stride>=size*components &&
        offset+stride*(a.count-1)+size*components<=b.length);
      const out=indices?new Uint32Array(a.count):new Float32Array(a.count*components);
      for(let i=0;i<a.count;i++) for(let j=0;j<components;j++) {
        const raw=bin[method](b.start+offset+i*stride+j*size,true);
        out[i*components+j]=a.normalized&&divisor?Math.max(-1,raw/divisor):raw;
      }
      return out;
    }

    function visit(index,parent) {
      const n=doc.nodes?.[index];
      check(n&&!path.has(index)&&path.size<48&&++nodesSeen<=512&&parts.length<96,'Cấu trúc mô hình quá phức tạp.');
      path.add(index);
      const transform=mul(parent,nodeMatrix(n));
      check(n.skin==null,'Hãy xuất mô hình GLB tĩnh, không kèm khung xương.');
      if (n.mesh!=null) {
        const mesh=doc.meshes?.[n.mesh];
        check(mesh?.primitives?.length && mesh.primitives.length+parts.length<=96);
        for (const p of mesh.primitives) {
          const attrs=p.attributes, mode=p.mode??4;
          check(attrs && [4,5,6].includes(mode) && !p.targets && !p.extensions?.KHR_draco_mesh_compression,
            'Cần lưới tam giác tĩnh, không nén Draco và không kèm biến dạng.');
          const vertices=read(attrs.POSITION,['VEC3']), count=vertices.length/3;
          const indices=p.indices==null?null:read(p.indices,['SCALAR'],true);
          const nPoints=indices?.length??count;
          verticesSeen+=count;
          triangles+=mode===4?Math.floor(nPoints/3):nPoints-2;
          check(nPoints>=3 && (mode!==4||nPoints%3===0) && triangles<=MAX_TRIANGLES && verticesSeen<=MAX_TRIANGLES*3 &&
            (!indices||indices.every(i=>i<count)),'Lưới lỗi hoặc vượt 120.000 tam giác.');
          for (let k=0;k<vertices.length;k+=3) {
            const v=point(transform,vertices[k],vertices[k+1],vertices[k+2]);
            for (let i=0;i<3;i++) { min[i]=Math.min(min[i],v[i]); max[i]=Math.max(max[i],v[i]); }
          }
          const mat=doc.materials?.[p.material]||{}, pbr=mat.pbrMetallicRoughness||{}, tex=pbr.baseColorTexture;
          const normals=attrs.NORMAL==null?null:read(attrs.NORMAL,['VEC3']);
          const uvIndex=attrs['TEXCOORD_'+(tex?.texCoord??0)];
          const uv=uvIndex==null?null:read(uvIndex,['VEC2']);
          const color=attrs.COLOR_0==null?null:read(attrs.COLOR_0,['VEC3','VEC4']);
          check((!normals||normals.length===count*3) && (!uv||uv.length===count*2) &&
            (!color||color.length===count*3||color.length===count*4) && (!tex||uv));
          parts.push({transform,vertices,indices,normals,uv,color,count:nPoints,mode,mat,pbr,tex});
        }
      }
      for (const child of n.children||[]) visit(child,transform);
      path.delete(index);
    }

    const roots=doc.scenes?.[doc.scene??0]?.nodes;
    check(roots?.length,'Mô hình không có cảnh 3D.');
    for (const root of roots) visit(root,I);
    const size=max.map((v,i)=>v-min[i]);
    check(parts.length && size.every(Number.isFinite) && size[1]>0 && Math.max(size[0],size[2])>0,
      'Mô hình chưa có hình học 3D có thể hiển thị.');
    const s=1/Math.max(size[1],size[0]/2.2,size[2]/2.2);
    const transform=mul(scale(s,s,s),move(-(min[0]+max[0])/2,-min[1],-(min[2]+max[2])/2));
    const halfX=size[0]*s/2, height=size[1]*s, halfZ=size[2]*s/2;
    const corners=[];
    for(const x of [-halfX,halfX]) for(const y of [0,height]) for(const z of [-halfZ,halfZ]) corners.push([x,y,z]);

    return {parts,corners,transform,height,texture(index) {
      const texture=doc.textures?.[index],source=texture?.extensions?.EXT_texture_webp?.source??texture?.source;
      const image=doc.images?.[source],sampler=doc.samplers?.[texture?.sampler]||{};
      check(['image/png','image/jpeg','image/webp'].includes(image?.mimeType) && image.uri==null,
        'Dùng tệp GLB có kết cấu PNG, JPEG hoặc WebP nhúng sẵn.');
      const b=bufferView(image.bufferView);
      return {blob:new Blob([new Uint8Array(bin.buffer,bin.byteOffset+b.start,b.length)],{type:image.mimeType}),sampler};
    }};
  }

  const VERTEX=`#version 300 es
    in vec3 aPosition, aNormal;
    in vec2 aUv;
    in vec4 aColor;
    uniform mat4 uWorld, uClip;
    out vec3 vWorld, vNormal;
    out vec2 vUv;
    out vec4 vColor;
    void main() {
      vec4 p=uWorld*vec4(aPosition,1.0);
      vWorld=p.xyz;
      vNormal=transpose(inverse(mat3(uWorld)))*aNormal;
      vUv=aUv; vColor=aColor;
      gl_Position=uClip*p;
    }`;
  const FRAGMENT=`#version 300 es
    precision highp float;
    in vec3 vWorld, vNormal;
    in vec2 vUv;
    in vec4 vColor;
    uniform sampler2D uTexture;
    uniform vec4 uFactor;
    uniform float uMode, uCut, uHit;
    uniform bool uUnlit;
    out vec4 outColor;
    void main() {
      vec4 col=texture(uTexture,vUv)*uFactor*vColor;
      if(uMode==1.0 && col.a<uCut) discard;
      vec3 n=normalize(length(vNormal)>0.001 ? vNormal : cross(dFdx(vWorld),dFdy(vWorld)));
      if(!gl_FrontFacing) n=-n;
      float lit=uUnlit ? 1.0 : 0.54+0.42*max(0.0,dot(n,normalize(vec3(-0.4,0.85,0.60))));
      vec3 rgb=pow(clamp(col.rgb*lit,0.0,1.0),vec3(1.0/2.2));
      outColor=vec4(mix(rgb,vec3(1.0),uHit),uMode==2.0 ? col.a : 1.0);
    }`;

  function renderer(canvas) {
    if (!canvas) {
      canvas=document.createElement('canvas');
      canvas.width=canvas.height=256;
    }
    const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true});
    check(gl,'Máy này chưa mở được WebGL 2 để xem mô hình 3D.');
    const program=gl.createProgram();
    for(const [type,source] of [[gl.VERTEX_SHADER,VERTEX],[gl.FRAGMENT_SHADER,FRAGMENT]]) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      check(gl.getShaderParameter(shader,gl.COMPILE_STATUS),'Máy này chưa chạy được hiệu ứng 3D.');
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    check(gl.getProgramParameter(program,gl.LINK_STATUS),'Máy này chưa chạy được hiệu ứng 3D.');
    const u=Object.fromEntries(['World','Clip','Factor','Mode','Cut','Hit','Unlit'].map(k=>[k,gl.getUniformLocation(program,'u'+k)]));
    const attributes=Object.fromEntries(['Position','Normal','Uv','Color'].map(k=>[k,gl.getAttribLocation(program,'a'+k)]));
    const white=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,white);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);

    async function load(blob) {
      check(blob?.size>0 && blob.size<=KhoMoHinh.MAX_BYTES,'Chọn tệp GLB có dung lượng tối đa 12 MB.');
      check(!gl.isContextLost(),'Phiên 3D đã gián đoạn. Hãy tải lại trang.');
      const model=describe(await blob.arrayBuffer());
      const textures=new Map(),buffers=[],arrays=[],parts=[];
      let texturePixels=0;
      function dispose() {
        for (const v of textures.values()) gl.deleteTexture(v);
        for (const b of buffers) gl.deleteBuffer(b);
        for (const a of arrays) gl.deleteVertexArray(a);
      }

      async function uploadTexture(index) {
        const {blob,sampler}=model.texture(index);
        const bitmap=await createImageBitmap(blob,{colorSpaceConversion:'none',premultiplyAlpha:'none'});
        try {
          texturePixels+=bitmap.width*bitmap.height;
          check(textures.size<8 && bitmap.width<=2048 && bitmap.height<=2048 && texturePixels<=8*1024*1024,
            'Tệp dùng quá nhiều kết cấu hoặc ảnh kết cấu lớn hơn 2048 px.');
          const texture=gl.createTexture(); textures.set(index,texture);
          gl.bindTexture(gl.TEXTURE_2D,texture);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.SRGB8_ALPHA8,gl.RGBA,gl.UNSIGNED_BYTE,bitmap);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,sampler.wrapS??gl.REPEAT);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,sampler.wrapT??gl.REPEAT);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,sampler.magFilter??gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,sampler.minFilter??gl.LINEAR_MIPMAP_LINEAR);
          gl.generateMipmap(gl.TEXTURE_2D);
          check(gl.getError()===gl.NO_ERROR,'Không mở được kết cấu trong tệp GLB.');
        } finally { bitmap.close(); }
      }

      function buffer(target,data) {
        const b=gl.createBuffer(); buffers.push(b);
        gl.bindBuffer(target,b);
        gl.bufferData(target,data,gl.STATIC_DRAW);
      }

      try {
        const images=new Set(model.parts.filter(p=>p.tex).map(p=>p.tex.index));
        for(const index of images) await uploadTexture(index);
        for(const p of model.parts) {
          const vao=gl.createVertexArray(); arrays.push(vao); gl.bindVertexArray(vao);
          for(const [key,data,num] of [['Position',p.vertices,3],['Normal',p.normals,3],['Uv',p.uv,2],
            ['Color',p.color,p.color?.length/(p.vertices.length/3)]]) {
            const a=attributes[key];
            if (!data) continue;
            buffer(gl.ARRAY_BUFFER,data);
            gl.enableVertexAttribArray(a);
            gl.vertexAttribPointer(a,num,gl.FLOAT,false,0,0);
          }
          if(p.indices) buffer(gl.ELEMENT_ARRAY_BUFFER,p.indices);
          parts.push({vao,transform:p.transform,texture:p.tex?textures.get(p.tex.index):white,
            color:p.pbr.baseColorFactor??[1,1,1,1],count:p.count,mode:p.mode,indexed:!!p.indices,
            alpha:({MASK:1,BLEND:2})[p.mat.alphaMode]||0,cut:p.mat.alphaCutoff??.5,
            unlit:!!p.mat.extensions?.KHR_materials_unlit,double:!!p.mat.doubleSided});
        }
        gl.bindVertexArray(null);
        check(gl.getError()===gl.NO_ERROR,'Máy không tải được lưới 3D này.');
      } catch(error) { dispose(); throw error; }
      return {parts:parts.sort((a,b)=>a.alpha-b.alpha),corners:model.corners,transform:model.transform,
        height:model.height,dispose};
    }

    function render(model,transform,clip,hit=false) {
      if(gl.isContextLost()) return false;
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.clearColor(0,0,0,0);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(program);
      gl.vertexAttrib4f(attributes.Color,1,1,1,1);
      gl.uniformMatrix4fv(u.Clip,false,clip);
      gl.uniform1f(u.Hit,hit?.76:0);
      const object=mul(transform,model.transform);
      for(const p of model.parts) {
        gl.bindVertexArray(p.vao);
        gl.bindTexture(gl.TEXTURE_2D,p.texture);
        const world=mul(object,p.transform);
        const sign=world[0]*(world[5]*world[10]-world[6]*world[9])-
          world[4]*(world[1]*world[10]-world[2]*world[9])+world[8]*(world[1]*world[6]-world[2]*world[5]);
        gl.frontFace(sign<0?gl.CW:gl.CCW);
        if(p.double) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE);
        gl.depthMask(p.alpha!==2);
        if(p.alpha===2) {
          gl.enable(gl.BLEND);
          gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
        } else gl.disable(gl.BLEND);
        gl.uniformMatrix4fv(u.World,false,world);
        gl.uniform4fv(u.Factor,p.color);
        gl.uniform1f(u.Mode,p.alpha);
        gl.uniform1f(u.Cut,p.cut);
        gl.uniform1i(u.Unlit,p.unlit);
        if(p.indexed) gl.drawElements(p.mode,p.count,gl.UNSIGNED_INT,0); else gl.drawArrays(p.mode,0,p.count);
      }
      return true;
    }

    function preview(model,angle) {
      const width=canvas.width,height=canvas.height;
      const span=Math.max(...model.corners.map(([x,y,z])=>Math.hypot(x,y-model.height/2,z)));
      const f=Math.min(width,height)*1.22,dist=span*2.55+.12;
      const transform=mul(move(0,0,-dist),mul(pitch(.14),mul(yaw(angle),move(0,-model.height/2,0))));
      return render(model,transform,view(f,width,height,0,0,0));
    }

    function draw(ctx,model,transform,clip,width,height,hit) {
      const matrix=mul(clip,transform);
      let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
      for(const v of model.corners) {
        const [x,y,,w]=point(matrix,...v);
        if(w<=.12) return null;
        const sx=(x/w+1)*width/2,sy=(1-y/w)*height/2;
        x0=Math.min(x0,sx);x1=Math.max(x1,sx);y0=Math.min(y0,sy);y1=Math.max(y1,sy);
      }
      const l=Math.max(0,Math.floor(x0)-1),r=Math.min(width,Math.ceil(x1)+1);
      const t=Math.max(0,Math.floor(y0)-1),b=Math.min(height,Math.ceil(y1)+1);
      if(r<=l||b<=t) return {x0,x1,y0,y1};
      const crop=[width/(r-l),0,0,0, 0,height/(b-t),0,0, 0,0,1,0,
        (width-r-l)/(r-l),(b+t-height)/(b-t),0,1];
      if(!render(model,transform,mul(crop,clip),hit)) return null;
      ctx.drawImage(canvas,l,t,r-l,b-t);
      return {x0,x1,y0,y1};
    }

    return {load,preview,draw};
  }

  window.MoHinh3D={renderer,view,mul,move,scale,yaw};
})();
