'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 const {world:codec,archive,palette}=MapLab;
 const paths={
  image:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2zM3 17l5-5 4 4 4-5 5 6M14 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  sample:'M13 6l3-3a3 3 0 0 1 5 4l-4 4M10 5l9 9M12 7L4 15l-1 6 6-1 8-8',
  batch:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  folder:'M3 7V5q0-1 1-1h6l3 3h7q1 0 1 1v2M2 10h20l-2 10H4z',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3q-1 0-1 2M12 17h.01',
  map:'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17M15 5v17',
  layers:'M12 2 1 8l11 6 11-6zM2 12l10 6 10-6M2 16l10 6 10-6',
  box:'M12 2 2 7v11l10 5 10-5V7zM2 7l10 5 10-5M12 12v11M7 5l10 5',
  grid:'M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18',
  expand:'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',fit:'M4 4h16v16H4zM8 8h8v8H8z',
  target:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M1 12h6m10 0h6M12 1v6m0 10v6',
  shield:'M12 2l9 4v5q0 7-9 11-9-4-9-11V6zM8 12l3 3 5-6',
  close:'M6 6l12 12M6 18 18 6',right:'M9 5l7 7-7 7',
  download:'M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5',
  file:'M5 2h9l5 5v15H5zM14 2v6h5M8 12h8M8 16h5',
  pin:'M20 10q0 5-8 12-8-7-8-12a8 8 0 1 1 16 0M15 10a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
  check:'M4 12l5 5L20 6'
 };
 const icon=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
 document.querySelectorAll('[data-icon]').forEach(n=>n.outerHTML=icon(n.dataset.icon));
 const fmt=n=>n.toLocaleString('en-US');
 const pct=(n,d)=>n>0 && n/d<.001?'<0.1%':n<d && n/d>.999?'>99.9%':(100*n/d).toFixed(1)+'%';
 const slotHelp='<code>%USERPROFILE%\\AppData\\LocalLow\\mkarpenko\\WorldBox\\saves</code>'+
   '<p>請先備份。若同名資料夾已存在，請改用空槽，勿合併或覆寫。確認 map.wbox 直接位於存檔槽資料夾內。</p>';
 const set=(id,t)=>$(id).textContent=t;
 const canvas=$('map'),ctx=canvas.getContext('2d');
 let source,world,terrain,original,layer='terrain',ratio=1,cx,cy,grid=false,pin,hover,drag,queued=false,report;
 let sw=0,sh=0,toastId,processing=false;
 const clamp=(n,min,max)=>Math.min(Math.max(n,min),max);
 const header=()=>world.demo?'範例地圖':world===source?'版本 '+world.version:'匯出預覽';
 const marked=()=>world.marked || (!world.demo && codec.markers.every(([x,y,n])=>world.map[world.tiles[y*world.w+x]]===n));
 function notify(t){
   clearTimeout(toastId);set('toast',t);$('toast').hidden=false;
   toastId=setTimeout(()=>$('toast').hidden=true,3300);
 }
 function modal(title,html){
   set('dialogTitle',title);$('content').innerHTML=html;
   if(!$('modal').open)$('modal').showModal();
   $('modal').scrollTop=0;
 }
 $('close').onclick=()=>$('modal').close();
 $('modal').onclick=e=>{if(e.target===$('modal')){
   const r=e.target.getBoundingClientRect();
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();
 }};
 function error(e){
   modal('無法完成操作','<p id="errorMessage"></p><button class="wide" id="again">返回</button>');
   set('errorMessage',e.message||'請檢查存檔是否完整。');$('again').onclick=()=>$('modal').close();
 }
 async function job(message,fn){
   if(processing)return;
   processing=true;$('modal').close();$('busy').hidden=false;set('busy',message);
   try{await new Promise(resolve=>setTimeout(resolve,24));await fn();}
   catch(e){console.error(e);error(e);}
   finally{$('busy').hidden=true;processing=false;}
 }
 function choose(){
   modal('開啟存檔','<p>選擇一個世界的存檔資料夾，或直接拖曳檔案到頁面。所有資料都留在本機。</p>'+
    '<button id="pickDir" class="primary wide">'+icon('folder')+' 選擇存檔資料夾</button>'+
    '<button id="pick" class="wide">'+icon('file')+' 選擇檔案或 ZIP</button>'+
    '<h3>只想看地圖？</h3><p>單獨選取 map.wbox 即可檢視。需要匯出時，請一次選取同一世界的五個檔案。</p>'+
    '<h3>生成的地圖會保留嗎？</h3><p>在本頁按「回生成器」即可返回。重新整理前請先儲存設定。開啟存檔不會更換生成器的匯出範本。「上傳」是瀏覽器的本機資料夾讀取確認。</p>');
   $('pickDir').onclick=()=>$('directory').click();
   $('pick').onclick=()=>$('files').click();
 }
 $('open').onclick=choose;
 $('guide').onclick=()=>modal('使用說明',
  '<h3>1　生成與比較</h3><p>選擇「風格」，在「世界」設定尺寸與種子，再按「套用並生成」。自訂混合按權重配置海岸與地勢，主構圖可手動指定。大陸差異會依同一種子調整各核心。主要大陸以河湖生成前的陸地計算。</p>'+
  '<p>「儲存設定」保留種子、演算法版本與選定方案。每邊 2–23 區塊，共最多 299 區塊。v0.16.0 沿用 v0.6.11 隨機地形，內建存檔範本尚未在遊戲中測試。</p>'+
  '<h3>圖片生成地圖</h3><p>按「匯入圖片」或拖入單張 PNG、JPEG。用「取海色」或「取陸色」點選原圖，調整色彩容差。透明剪影可用「透明度」。手繪圖選「線稿」會填滿封閉區域，湖泊也會填滿。缺口修補可能接合狹窄海峽，請用疊合預覽確認。</p>'+
  '<p>拖曳或按方向鍵移動圖片，設定縮放及區塊尺寸。擴圖預設補海，貼邊大陸可選「延伸邊緣」。保留小島會嘗試替消失的島嶼補一格。生成前請儲存原世界設定。</p>'+
  '<p>「忠實還原」依距岸遠近生成高度，預設保留所有陸格。「依輪廓生成」依海陸和分區安排山脈、平原及河湖。兩種方式都只讀取圖片的海陸輪廓。按「返回匯入」會帶回取景、辨識和圖例設定。取消可保留當前地圖，重新生成會更換底圖並清除後續調整。設定 JSON 不含圖片檔，重開分頁後要重新取景請再選原圖。按「回預設世界」返回隨機生成器。</p>'+
  '<h3>高度圖與校準</h3><p>「灰階」使用 8 位元亮度。先選海陸來源，再設定明暗方向及高度範圍。沒有標尺可選相對高度。黑色也可以是陸地，海陸門檻只在選用時生效。若有負海拔，水域的負值可表示水深。JPEG 或陰影圖僅供近似參考。</p>'+
  '<h3>從彩色圖例建立高度</h3>'+
  '<p>選「高度圖 · 分層設色」。有橫向或縱向圖例時按「框選圖例」，用橙框圈選一條完整色帶，避開刻度和文字。按「裁到色帶旁」或用綠框保留地圖，確認後套用。若色帶落在綠框內，該處會留白。「恢復原圖」可移除裁切與留白。</p>'+
  '<p>漸層從左到右或從上到下讀取。選「陸高漸層」或「水深漸層」，核對起點和終點，方向相反時按「對調」。海陸分兩次框選，第二次勾選保留另一組，也可以一邊用漸層、一邊用離散色塊。</p>'+
  '<p>漸層按色票順序內插，每列只填一個刻度，全組必須遞增或遞減。點編號可「插入中間校準點」，再依原圖取色和改刻度。生成後可在「高度」重校，新增或更換顏色需要原圖。</p>'+
  '<p>沒有圖例時可按「無圖例推估」，也能用「分析主要顏色」逐一挑色。兩種自動建表方式都只推估高度與水深，無法讀取刻度文字。請對照原圖核對用途、上下限與單位，再按「已確認刻度」。水深請填 0 或正值。</p>'+
  '<p>點色票編號可反白該層、設定個別容差及移動整列。拖曳編號只調整列序。「反轉高度順序」會分別反轉陸地和水域的高度配對。RGB 沿用原本的比對方式，OKLab 依視覺色差比對。個別容差留空沿用共用值，填 0 只接受相同色或恰好落在漸層線上的顏色。</p>'+
  '<p>「色階」與「高程信度」用紫色標出難以區分的顏色，桃紅色標出其他缺值。全圖未辨識或陸高缺值超過 2% 時，按「檢查未辨識區域」選擇校正或接受推估。色差容許值只影響像素辨識。忠實模式在同一陸塊補值，全島缺值則用距岸坡度。</p>'+
  '<p>「我的圖例範本」可儲存色票、標尺、圖例水深資料與色差設定，按「匯出全部」備份。生成後到「高度 → 高度分布」查看原圖陸格的高度占比和補值格數。未確認的推估標記會隨地圖設定保存，之後仍可重校色帶。</p>'+
  '<p>「圖例水深資料」預設自動判斷。水深漸層會依校準點計算。離散色塊中，占可信水格至少 1% 的水色有兩種以上時，依圖例還原水深。單色海洋則交由「海洋水深」生成。可在匯入時手選，生成後也能到「高度」更改。關閉河湖仍會保留原圖中辨識出的水域。</p>'+
  '<p>新匯入的高度圖預設採用「山脊與高原」。舊設定沿用「經典」。在「高度 → 地格判定」切換後按「套用並生成」，可用「山地分布」和「遊戲地格」對照結果。金色和白色表示山地與山峰，綠色表示可通行陸地。</p>'+
  '<p>提高「山地敏感度」可讓較低的支脈成山，提高「高原保留程度」可保留寬闊平緩的腹地。兩項設定只調整地格，原圖的低鞍部和深谷仍可能讓山脈分段。調整套用全圖，預設不生成河湖。在「環境」更換氣候與群系。請儲存設定 JSON 以保留高度資料，匯出的遊戲 ZIP 只含地格與遊戲資料。重新取色或裁切需要原圖。</p>'+
  '<h3>在原圖範圍內生成山勢</h3>'+
  '<p>匯入灰階或分層設色圖，或載入已有高度來源的設定，在「高度模式」選擇「高度約束生成」。灰階與陸高漸層可先試 ±300 公尺，誤差為 0 時保留已知高度。離散色塊填 0 會在各色帶內生成山脊與谷地。若色帶是 1,000～2,000 公尺，填 200 就允許 800～2,200 公尺。百分比以換算上限計算，例如 6,000 公尺的 5% 是 300 公尺。</p>'+
  '<p>展開「地形微調與缺值處理」控制起伏、尺度、平滑、山脈連續性及每塊陸地的山口上限。山脈連續性只調整新增的起伏。山口只在允許的高度內開闢。保守補值採用同島最近高度，自然補全參考周邊地勢，自由生成可在缺值區內造山。勾選低可信陸格後，這些格子會改用補值規則。想恢復原圖山勢可切回「忠實高度還原」。</p>'+
  '<h3>只重抽一塊陸地</h3>'+
  '<p>高度與環境參數由全圖共用。先套用設定，再到「重算 → 所選陸塊」，於清單或大陸分區圖選擇陸塊。重抽山勢會連動河湖和生態。忠實高度與沒有可變高度的陸塊仍可重抽降雨、氣候或植被。選「整張地圖」會保留各陸塊的個別重算次數。</p>'+
  '<p>「來源偏差」比較現在的海拔與同一標尺下忠實還原的參考值，色帶內的正常起伏也能看見。「上步高度差」比較兩次生成的工作高程。「查看差異」則顯示地格、植被與冰雪的變化。設定 JSON 保存重算次數，重新載入後可再調整。復原只保留本頁的上一步。</p>'+
  '<div id="aiPrompts"></div>'+
  '<h3>大陸分區與輪廓骨架</h3><p>圖片生成後，按地圖下方「大陸分區」，點選相連的陸地或用清單切換。也可用方向鍵移動後按 Enter 選取。每塊陸地可獨立指定 1 到 16 區，以陸格數為上限。「恢復自動」只影響目前選取的陸塊。</p>'+
  '<p>按分區編號可定位中心。切到「輪廓骨架」後，可依序查看主軸兩端、腹地、地峽與半島候選。未滿 32 格的陸塊保留分區，略過骨架分析。分區會隨設定儲存。忠實還原時只更新分析圖。依輪廓或高度約束生成時可能改變該陸塊的山勢與水系，忠實高度則保持原來的高度。</p>'+
  '<h3>依輪廓生成</h3><p>也能從舊圖片設定按「依輪廓生成山川」。原先鎖定的陸地會繼續保留。想增加河湖，可在「山川」勾選允許河湖占用陸格。選風格或輸入混合權重，到「環境」調整氣候、群系和植被，再按「套用並生成」。</p>'+
  '<p>「多樣山系」會考慮黃色主軸、藍色分支、分區及遠離骨架的陸地。較寬的半島可能有中央山脈、沿岸山帶或平原。舊設定預設沿用「經典山系」，可在「山川」切換後按「套用並生成」比較。</p>'+
  '<p>「重算」可選單塊陸地或整張地圖。山勢改變會連動水系與生態，單獨重算植被會保留地格。重算後可查看差異、復原上一步。儲存設定保留重算結果，重新載入會清除復原紀錄。</p>'+
  '<p>「測點」依選取的陸塊顯示陸路與水路。可按字母定位起終點。路線中斷不會自動挖通或填平地形。若要回到原圖的地形，請按「山川」的「回距岸坡度」。</p>'+
  '<h3>地圖調整</h3><p>隨機世界和圖片地圖都能使用。到「重算」點圖選取陸塊，或從清單選全圖、群島或單島。單抽河湖保留雨量，單抽植被保留地格。切換為「完整連動」後，下次套用會重算全圖降雨、水系與生態。</p>'+
  '<p>在「島嶼」新增單島或群島，點海面選中心。也能在「方向、密度與種子」點兩端定方向。主島位置滿意後可只重抽伴島。紅色輪廓代表衝突，可縮小半徑或換位置。</p>'+
  '<p>新匯入地圖預設「自動判斷」，保留已辨識的水深資料，在空白處自然生成。想重做整片海洋可選「自然生成」，或選「混合生成」保留七成原圖水深。在「水深」可單獨重抽海底、調整大陸棚和島間淺海，遠洋地形頻率設成 0 就會關閉。水深圖呈現連續深度，遊戲地格仍分三級。</p>'+
  '<p>在「重塑」可分別降低海岸與內陸高度保真度，或單獨重抽一項。高度圖預設遵守原圖限制。展開「保護區」按「點圖新增」，可在重塑前保留指定範圍內的海陸、地形與生態。預覽後按套用才會寫入設定。</p>'+
  '<p>「自然化」可調整海岸和近岸小島。先看差異或遊戲地格，再決定是否套用。到「原始圖」可比較、恢復海岸或高度、清除手動島嶼或還原整張地圖。儲存設定會保留初始圖與已套用的調整，重載後沒有上一步紀錄。</p>'+
  '<h3>隨機世界的快速重算與加島</h3><p>使用 v0.6.11 地形，到「快速」選擇重算類別，或按「新增島嶼」點選海面。調整半徑或重抽輪廓，確認後會更新三案，可復原最近一次調整。換種子、尺寸或演算法會清除手動島嶼，建議先儲存設定。</p>'+
  '<h3>批量生成</h3><p>依相同參數生成 2 至 6 個不同種子的世界。點縮圖放大，保留喜歡的候選圖，再重抽其餘位置。選用後仍能比較三種地形方案。</p>'+
  '<h3>2　探索地圖</h3><p>可把任一角拖到預覽中央，用滾輪放大游標指向的地格。點一下鎖定座標，用方向鍵逐格移動，再點同一格或按 Esc 解除。＋／－以畫面中央縮放。按縮放百分比、「適合視窗」或在地圖上按 0 回到全圖。左下角為 (0, 0)。地形圖按地格代表色繪製，原圖另外包含植被與建物。</p>'+
  '<h3>3　匯出 ZIP</h3><p>生成器內建版本 17 空白範本。可改世界名稱並輸入空槽號碼，或選「五個檔案平放」。匯出選項不會寫入地形設定。自選相容空白範本會沿用法則、鏡頭縮放與空白統計庫。</p>'+
  '<p>開啟既有存檔後，A 原樣往返保留原資料，可能包含玩家資訊。B 在全深海範本的 (3, 7)、(25, 9)、(8, 31) 放入沙地、低土、山地。空白模式保留全深海。這三種驗證輸出都平放五檔。</p>'+
  '<h3>4　透過檔案總管放入遊戲（Windows）</h3><p>先解壓至暫存位置，再把 save 加上槽號的資料夾整個複製到下列位置。平放格式請先自建空槽資料夾，再放入五檔。</p>'+slotHelp+
  '<h3>5　氣候與群系</h3><p>在「環境」調整風向、降雨與群系。指定比例按可用土壤分配。自由配置可點地圖鎖定核心。請按「套用並生成」，再查看面積與比例。ZIP 預覽以地形為主。</p>'+
  '<h3>6　跨區交通與評分</h3><p>在下方切換三案。「評分」顯示腹地間的路線及封閉隘口的結果，點測線可定位。權重只改推薦，手選的方案會保留。自然生成優先保留原貌，必要條件會先檢查。分數只評估地形，不能預測軍隊或船隻行為。</p>'+
  '<h3>7　核對地形</h3><p>選「遊戲地格」查看匯出預覽的代表色和凍結區。在「評分」點地形檢查數字，可放大查看河段、海岸或山峰。方塊邊長只反映最厚的一處，請連同兩側的丘陵與谷地一起看。</p>'+
  '<h3>8　大陸與邊界</h3><p>v0.6.6 可在「世界」調整 10% 到 95% 的陸地率，指定環海、延伸或分別設定四側。圖外不提供捷徑。「山川」可調整島群、選擇相對雙灣，或讓一塊或多塊大陸環抱內海。評分會列出各側接壤和實際出口。「同原貌」表示地格及凍結狀態相同。</p>'+
  '<h3>9　河網與內海出口</h3><p>v0.6.7 的陸橋會避開集水量大的河段，河流可沿陸橋兩側改道。多陸共圍時，側灣也能成為出海口。請在「評分」檢查出口能否各自通航。</p>'+
  '<h3>10　交通測點</h3><p>v0.6.8 會在三案使用同一組測點。原腹地測點若被河道覆蓋，會先確認原區域仍有過半相通，再找共用點。無法比較的測線不計分。水路標為「局部」時仍可查看航程，評分只採通海水域與候選港岸覆蓋。內海暫時封口只影響量測。</p>'+
  '<h3>11　五型構圖與山川</h3><p>v0.6.9 會依種子變化平原位置、半島走向、谷地開口、內海側灣與山系起伏。在「評分 → 地形檢查」點選直河段或最大河口集水區，可回到遊戲地格查看。比較新舊版時，請固定種子與方案。</p>'+
  '<h3>12　大島與緯度</h3><p>v0.6.10 可在「山川」指定 1 至 4 座大島。自動模式容許沒有大島。隨機規模通常約為所屬大陸的 2%，極少會達 6～8%。若指定條件無法滿足，可調低陸地率或改用自動。在「評分」點大島查看連續土壤與通海岸線。這些是地形條件，實際建城仍需在遊戲確認。「環境」的緯度範圍可讓地圖只呈現一部分世界。</p>'+
    '<h3>13　大島與海岸</h3><p>v0.6.11 先為放得下的大島預留面積，再調整大陸岸線，減少成排的細長沙嘴。載入 v0.6.10 設定時仍採用原有海岸。要比較修正效果，請在「風格」切換至 v0.6.11，套用後選回相同方案。</p>'+
    '<p>舊版 JSON 沿用原演算法。可在「風格」切換地形演算法再生成。v0.6.5 及更早版本的陸地率限制為 20% 至 70%。比較時請固定同一方案。v0.3、v0.5 可先選風格升級。存檔版本 16 與不完整存檔只供檢視。</p>');
 async function importFiles(list){
   if(!list.length)return;
   await job('正在解碼與檢查地形…',async()=>{
     const obj=await codec.load(await archive.read(list));
     const bitmap=obj.files['preview.png']?await palette.original(obj):null;
     start(obj,bitmap);
     notify('已讀取 '+obj.name+'　·　'+fmt(obj.tiles.length)+' 格');
   });
 }
 for(const input of [$('files'),$('directory')])input.onchange=()=>{
   const list=[...input.files];input.value='';importFiles(list);
 };
 let depth=0;
 window.addEventListener('dragenter',e=>{
   if(!e.dataTransfer.types.includes('Files'))return;
   e.preventDefault();depth++;
   if($('imageDialog').open){$('imageDialog').classList.add('dragging');return;}
   set('drag',world.generated?'放開以匯入圖片或讀取存檔':'放開以讀取一個存檔');
   $('drag').hidden=false;
 });
 window.addEventListener('dragover',e=>e.preventDefault());
 window.addEventListener('dragleave',()=>{
   depth=Math.max(0,depth-1);
   if(!depth){$('drag').hidden=true;$('imageDialog').classList.remove('dragging');}
 });
 window.addEventListener('drop',async e=>{
   e.preventDefault();depth=0;$('drag').hidden=true;
   $('imageDialog').classList.remove('dragging');
   if(processing||$('legendPicker').open||!e.dataTransfer.types.includes('Files'))return;
   const list=[...e.dataTransfer.files];
   if($('imageDialog').open)return studio.images.drop(list);
   if(world.generated&&list.length===1&&/\.(png|jpe?g)$/i.test(list[0].name)&&!document.querySelector('dialog[open]'))
     return studio.images.drop(list);
   const items=e.dataTransfer.items;
   const folder=items.length===1&&items[0].webkitGetAsEntry?.();
   if(!folder?.isDirectory){importFiles(list);return;}
   try{
     const reader=folder.createReader(),files=[];
     for(;;){
       const entries=await new Promise((res,rej)=>reader.readEntries(res,rej));
       if(!entries.length)break;
       for(const item of entries)if(item.isFile&&archive.names.includes(item.name))
         files.push(await new Promise((res,rej)=>item.file(res,rej)));
     }
     if(!files.length)throw new Error('這個資料夾中沒有存檔，請直接選擇一個 save 資料夾。');
     importFiles(files);
   }catch(err){error(err);}
 });

 function start(data,bitmap,reset=true){
   original?.close();original=bitmap;source=data;report=null;
   const generated=!!data.generated;
   $('studio').hidden=$('view').hidden=$('variants').hidden=!generated;
   $('returnStudio').hidden=$('inspector').hidden=generated;
   if(!generated){$('legend').hidden=true;set('mapHint','滾輪縮放　·　拖曳平移　·　點選定位');}
   document.body.classList.toggle('generating',generated);
   $('mode').value='A';$('size').value='0';
   for(const opt of $('mode').options) opt.disabled=opt.value!=='A'&&!data.template;
   change(reset);
 }
 function change(reset=true){
   const mode=$('mode').value;
   world=mode==='A'?source:codec.testWorld(source,mode,codec.sizes[+$('size').value]);
   terrain=world.generated?studio.canvas():palette.render(world);layer='terrain';pin=hover=null;drag=null;
   $('pointerTip').hidden=true;
   $('layers').hidden=!original||world!==source;
   $('locate').hidden=!!world.generated||!marked();
   $('sizeLine').hidden=mode==='A';
   $('controls').hidden=!source.writable;
   set('title',world.name);$('title').title=world.name;set('badge',header());
   set('dims',world.w+' × '+world.h);set('total',fmt(world.tiles.length));
   set('format',world.demo?'示意資料':(world.w/64)+' × '+(world.h/64)+' 區塊');
   const count=world.tiles.length;
   $('balance').innerHTML='<span>陸地與其他 '+pct(count-world.water,count)+'</span><span>水域 '+pct(world.water,count)+'</span>';
   $('balance').title='一般水域按深海、近海與淺水基底計算，包含其覆冰格。';
   $('bar').innerHTML='<i style="width:'+100*(count-world.water)/count+'%"></i>';
   $('all').innerHTML='全部 '+world.stats.length+' 種'+icon('right');
   rows($('shortList'),world.stats.slice(0,6));
   $('report').hidden=true;report=null;$('compare').hidden=!!world.demo;
   if(world.generated){if(reset)fitView();refresh();return;}
   const ok=source.writable;
   set('ready',source.demo?'尚未載入':ok?'可匯出':'唯讀');
   $('ready').classList.toggle('success',!!ok);
   let t;
   if(source.demo)t='開啟本機存檔，檢查地形編碼。使用全深海空白範本可製作三格標記測試。';
   else if(source.version===16)t='版本 16 可檢視地形。請在遊戲中另存為版本 17 再匯出。';
   else if(source.missing.length)t='僅供檢視。請重新選取完整資料夾，缺少 '+source.missing.join('、')+'。';
   else if(!ok)t='無法保留原始索引或缺少摘要，本次僅供預覽。';
   else if(mode==='A')t=source.template?'空白範本已確認。可原樣往返或改選三格標記。':'重編地形並保留原始附檔。修改測試請開啟全深海空白範本。';
   else t=mode==='B'?'沙地、低土、山地各一格。可按「定位三格」檢查。':'以目前範本建立全深海、無文明的世界。';
   set('notice',t);
   $('export').classList.toggle('primary',!!ok);
   $('export').innerHTML=ok?icon('download')+' 驗證並下載 ZIP':icon('folder')+(source.demo?'選擇存檔資料夾':'開啟其他存檔');
   fitView();refresh();
 }
 $('mode').onchange=$('size').onchange=change;
 function details(id){
   const data=palette.info(world.map[id]);
   if(world.colors)data.color=world.colors[id];
   return data;
 }
 function rows(container,stats,long=false){
   container.replaceChildren();
   for(const t of stats){
     const {label,color}=details(t.id);
     const row=document.createElement('div');
     row.className='stat';row.title=t.name;
     row.innerHTML='<i class="swatch"></i><span></span><em>'+fmt(t.count)+'</em><b>'+pct(t.count,world.tiles.length)+'</b>';
     row.firstChild.style.backgroundColor=color;
     row.children[1].textContent=label;
     if(long){
       const id=document.createElement('small');id.textContent=t.name;
       row.children[1].append(id);
     }
     container.append(row);
   }
 }
 $('all').onclick=()=>{
   modal('地格分布 · '+world.stats.length+' 種','<input id="search" type="search" aria-label="搜尋地格" placeholder="搜尋名稱或地格代碼"><div id="list"></div>');
   const search=$('search');search.oninput=()=>{
     const q=search.value.trim().toLowerCase(),r=world.stats.filter(t=>(details(t.id).label+' '+t.name).toLowerCase().includes(q));
     rows($('list'),r.slice(0,256),true);
     if(!r.length)set('list','找不到地格。');
     if(r.length>256)$('list').append('僅顯示前 256 項，請輸入關鍵字縮小範圍。');
   };
   search.oninput();search.focus();
 };
 function showReport(){
   const lines=report.lines.map(t=>'<div class="check">'+icon('check')+'<span>'+t+'</span></div>').join('');
   const instruction=report.prefix?'將 ZIP 解壓到暫存位置，把裡面的 <code>'+report.prefix+'</code> 整個複製到下列位置，外層的解壓資料夾不用複製。':
     '這份 ZIP 平放五個檔案。請在下列位置建立新的空槽資料夾，再將五檔放入。';
   modal('瀏覽器驗證通過','<code id="downloadedFile"></code>'+lines+'<h3>放入遊戲（Windows）</h3><p>'+instruction+'</p>'+slotHelp+
     '<div>本次僅核對檔案內容，尚未在遊戲中測試。</div><button id="saveAgain" class="wide">'+icon('download')+' 再次下載 ZIP</button>');
   set('downloadedFile',report.filename);
   $('saveAgain').onclick=download;
 }
 function download(){
   const url=URL.createObjectURL(report.zip),a=document.createElement('a');
   a.href=url;a.download=report.filename;document.body.append(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),60000);
 }
 $('report').onclick=showReport;
 $('compare').onclick=()=>$('other').click();
 $('other').onchange=async()=>{
   const list=[...$('other').files];$('other').value='';
   if(!list.length)return;
   await job('正在比對地形與凍結狀態…',async()=>{
     const other=await codec.load(await archive.read(list));
     const d=codec.compare(world,other);
     const plants=MapLab.ecology.compare(world,other);
     modal('逐格比對結果','<p id="comparison"></p><h3 id="counts"></h3><pre id="samples"></pre><p id="plantComparison"></p>'+
       '<p>植被只核對本版生成器已知物種的位置和種類。編號、動畫幀、其他物件與遊戲時間另計。</p>');
     set('plantComparison','已知植被 '+fmt(plants.before)+' → '+fmt(plants.after)+' 格，位置或種類差異 '+fmt(plants.changed)+' 格');
     set('comparison',world.name+'（v'+world.version+'） → '+other.name+'（v'+other.version+'）');
     set('counts',fmt(world.tiles.length)+' 格中，地格差異 '+fmt(d.changed)+'，凍結差異 '+fmt(d.ice));
     $('counts').classList.toggle('diff',!!(d.changed||d.ice));
     set('samples',d.examples.length?'差異位置（最多列出 8 格）\n'+d.examples.join('\n'):'地格與凍結狀態完全一致。');
   });
 };
 function generatedExport(){
   const target=world;
   modal('匯出世界存檔',$('exportOptions').innerHTML);
   $('confirmExport').querySelector('i').outerHTML=icon('download');
   const form=$('saveForm'),name=$('worldName'),slot=$('saveSlot'),confirm=$('confirmExport');
   name.value=target.name;
   let files=[];
   function preview(){
     const folder=$('saveLayout').value==='folder',local=$('saveTemplate').value==='local';
     $('slotLine').hidden=slot.disabled=$('slotNote').hidden=!folder;
     $('localTemplate').hidden=!local;
     confirm.disabled=true;
     set('zipName','');
     try{
       if(folder&&!slot.value){
         set('zipLayout','輸入槽號後，五個檔案會放在同一個 save 資料夾。');
         return;
       }
       const info=codec.exportInfo(target,name.value,folder?slot.value:null);
       set('zipLayout',info.prefix?info.prefix+'map.wbox 等 5 個檔案':'ZIP 根目錄 · 5 個檔案');
       if(local&&!files.length){set('zipName','請選擇空白範本。');return;}
       set('zipName',info.filename);
       confirm.disabled=false;
       return {...info,files:local?files:null};
     }catch(e){set('zipLayout',e.message);}
   }
   $('pickTemplate').onclick=()=>$('templateDir').click();
   $('pickTemplateZip').onclick=()=>$('templateZip').click();
   for(const f of [$('templateDir'),$('templateZip')])f.onchange=()=>{
     files=[...f.files];f.value='';
     set('templateChoice',files.length?'已選取 '+(files.length===1?files[0].name:files.length+' 個檔案'):'');
     preview();
   };
   form.oninput=preview;
   form.onsubmit=e=>{
     e.preventDefault();
     const options=preview();
     if(!options)return;
     job('正在封裝並逐格檢查遊戲地形與預覽…',async()=>{
       const local=options.files?await codec.load(await archive.read(options.files)):null;
       const template=await MapLab.blankV17(local);
       const result=await codec.build(template,'terrain',null,target,options);
       report={zip:result.zip,filename:result.filename,prefix:options.prefix,
         lines:[(local?'自選':'內建')+'範本 · 版本 17 · '+target.w+' × '+target.h+'，五檔完整',
         fmt(target.tiles.length)+' 格與目標地形相符，差異 0 格','植被 '+fmt(target.plantCount||0)+' 筆，凍結 '+fmt(target.ice.size)+' 格','大預覽核對地格與山地冰雪，不繪植被與交通標記']};
       download();showReport();
     });
   };
   preview();slot.focus();
 }
 $('export').onclick=()=>{
   if(!source.writable){if(source.demo)$('directory').click();else choose();return;}
   job('正在封裝、重讀並逐格比對…',async()=>{
     const mode=$('mode').value;
     const result=await codec.build(source,mode,codec.sizes[+$('size').value]);
     const lines=['ZIP 五檔完整，CRC 校驗通過','版本 17 · '+world.w+' × '+world.h+'，逐列編碼正確',
       fmt(world.tiles.length)+' 格與預期相符，差異 0 格'];
     if(mode==='A'){
       lines.push('原樣往返，四個附檔逐位元組相同');
       if(source.template || (source.w===256 && source.h===256 && source.stats.length===10 && source.stats.some(s=>s.name==='soil_high:paradox_high'))){
         const diff=await palette.compare(source);
         lines.push('地形代表色與原預覽有 '+fmt(diff)+' 個像素不同');
       }
     }else lines.push((mode==='B'?'已放置 3 格標記':'全圖為深海')+'，大預覽逐格相符');
     report={zip:result.zip,filename:result.filename,lines};
     $('report').hidden=false;download();showReport();
   });
 };

 // 預覽中心以左上角為原點，單位為格。限制在最外一圈格心，四角都能置中。
 const cellSize=()=>Math.min(sw/world.w,sh/world.h)*ratio;
 function moveTo(x,y){
   cx=clamp(x,.5,world.w-.5);
   cy=clamp(y,.5,world.h-.5);
   queue();
 }
 function geometry(){
   const s=cellSize();
   return {s,x:sw/2-cx*s,y:sh/2-cy*s};
 }
 function fitView(){
   ratio=1;hover=null;
   if(world.generated&&studio.analysing())pin=null;
   moveTo(world.w/2,world.h/2);
 }
 function zoom(f,x=sw/2,y=sh/2){
   const old=cellSize();
   if(!old)return;
   ratio=clamp(f,.5,Math.max(32,world.w/8));
   // 補回游標到畫面中心的距離在縮放前後相差的格數。
   const delta=1/old-1/cellSize();
   hover=null;
   moveTo(cx+(x-sw/2)*delta,cy+(y-sh/2)*delta);
 }
 function center(x,y){moveTo(x+.5,world.h-y-.5);}
 function locate(){
   const scale=Math.min(sw/40,sh/45);
   ratio=scale/Math.min(sw/world.w,sh/world.h);
   pin={x:3,y:7};center(14,18);
 }
 function queue(){if(!queued){queued=true;requestAnimationFrame(paint);}}
 function refresh(){
   $('terrain').setAttribute('aria-pressed',layer==='terrain');
   $('preview').setAttribute('aria-pressed',layer==='original');
   $('grid').setAttribute('aria-pressed',grid);
   queue();
 }
 function paint(){
   queued=false;
   if(!world||!sw||!sh)return;
   const {s,x,y}=geometry(),W=world.w*s,H=world.h*s;
   ctx.setTransform(canvas.width/sw,0,0,canvas.height/sh,0,0);
   ctx.clearRect(0,0,sw,sh);ctx.imageSmoothingEnabled=false;
   ctx.drawImage(layer==='terrain'?terrain:original,x,y,W,H);
   if(world.generated)studio.draw(ctx,x,y,s);
   if(grid){
     const step=s>=7?1:s>=1?8:64;
     ctx.save();ctx.beginPath();ctx.rect(x,y,W,H);ctx.clip();
     ctx.strokeStyle='#ecf8ff42';ctx.lineWidth=1;ctx.beginPath();
     for(let i=x;i<x+W;i+=step*s){if(i<0)continue;if(i>sw)break;ctx.moveTo(i,y);ctx.lineTo(i,y+H);}
     for(let j=y;j<y+H;j+=step*s){if(j<0)continue;if(j>sh)break;ctx.moveTo(x,j);ctx.lineTo(x+W,j);}
     ctx.stroke();ctx.restore();
   }
   set('scale',Math.round(ratio*100)+'%');
   const pt=pin||hover;
   $('pointerTip').hidden=true;
   if(!pt){set('coords','X —　Y —');set('tile','');return;}
   const i=pt.y*world.w+pt.x,idx=world.tiles[i],t=world.map[idx];
   const xx=x+pt.x*s,yy=y+(world.h-pt.y-1)*s;
   set('coords','X '+pt.x+'　Y '+pt.y);
   const desc=world.generated?studio.detail(i):'';
   set('tile',desc||details(idx).label+(world.ice.has(i)?' ❄':''));
   $('tile').title=desc?desc+' · '+t:t;
   if(pin){
     const ring=world.generated&&studio.marker(i);
     const r=Math.max(6,s,ring||0);
     const X=xx+(s-r)/2,Y=yy+(s-r)/2;
     ctx.beginPath();
     if(ring)ctx.arc(X+r/2,Y+r/2,r/2,0,Math.PI*2);
     else ctx.rect(X,Y,r,r);
     ctx.strokeStyle='#142437';ctx.lineWidth=4;ctx.stroke();
     ctx.strokeStyle='white';ctx.lineWidth=1.8;ctx.stroke();
     if(xx+s>=0&&yy+s>=0&&xx<sw&&yy<sh){
       const el=$('pointerTip');el.textContent=desc||t;el.hidden=false;
       el.style.left=clamp(X+r+9,4,sw-el.offsetWidth-5)+'px';el.style.top=clamp(Y-42,6,sh-el.offsetHeight-5)+'px';
     }
   }
 }
 function point(e){
   const r=canvas.getBoundingClientRect(),g=geometry();
   const x=Math.floor((e.clientX-r.left-g.x)/g.s),y=world.h-1-Math.floor((e.clientY-r.top-g.y)/g.s);
   return x<0||y<0||x>=world.w||y>=world.h?null:{x,y};
 }
 canvas.onwheel=e=>{
   e.preventDefault();const r=canvas.getBoundingClientRect();zoom(ratio*(e.deltaY<0?1.2:1/1.2),e.clientX-r.left,e.clientY-r.top);
   hover=point(e);
 };
 canvas.onpointerdown=e=>{
   if(e.button!==0||drag)return;canvas.setPointerCapture(e.pointerId);
   drag={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false};
 };
 canvas.onpointermove=e=>{
   if(drag){
     if(drag.id!==e.pointerId)return;
     const x=e.clientX-drag.x,y=e.clientY-drag.y;
     if(Math.abs(x)+Math.abs(y)>4)drag.moved=true;
     if(drag.moved){
       // 每次從已限制的位置繼續拖曳，碰到邊界後反向移動立即生效。
       const s=cellSize();
       moveTo(cx-x/s,cy-y/s);
       drag.x=e.clientX;drag.y=e.clientY;canvas.classList.add('dragging');
     }
   }
   hover=point(e);queue();
 };
 canvas.onpointerup=e=>{
   if(drag?.id!==e.pointerId)return;
   if(!drag.moved){
     const pt=point(e);
     if(world.generated&&studio.place(pt))pin=null;
     else pin=pin && pt && pin.x===pt.x && pin.y===pt.y?null:pt;
   }
   drag=null;canvas.classList.remove('dragging');queue();
 };
 canvas.onlostpointercapture=canvas.onpointercancel=e=>{
   if(drag?.id===e.pointerId){drag=null;canvas.classList.remove('dragging');}
 };
 canvas.onpointerleave=()=>{hover=null;queue();};
 canvas.onkeydown=e=>{
   const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];
   if(delta){
     e.preventDefault();const p=pin||hover||{x:Math.floor(cx),y:world.h-1-Math.floor(cy)};
     pin={x:clamp(p.x+delta[0],0,world.w-1),y:clamp(p.y+delta[1],0,world.h-1)};
     center(pin.x,pin.y);
   }else if(e.key==='Enter'&&world.generated&&pin&&studio.place(pin)){pin=null;queue();}
   else if(e.key==='+'||e.key==='=')zoom(ratio*1.4);
   else if(e.key==='-')zoom(ratio/1.4);
   else if(e.key==='0')fitView();
 };
 document.addEventListener('keydown',e=>{
   if(e.key!=='Escape'||document.querySelector('dialog[open]'))return;
   if(world.generated&&studio.cancel())return;
   if(pin){pin=null;queue();}
   else if(document.body.classList.contains('expanded'))$('full').click();
 });
 $('grid').onclick=()=>{grid=!grid;refresh();if(grid)notify('自適應網格　·　放大後可查看單格');};
 $('terrain').onclick=()=>{layer='terrain';refresh();};$('preview').onclick=()=>{layer='original';refresh();};
 $('fit').onclick=$('scale').onclick=fitView;
 $('minus').onclick=()=>zoom(ratio/1.4);$('plus').onclick=()=>zoom(ratio*1.4);
 $('full').onclick=()=>{const on=document.body.classList.toggle('expanded');$('full').setAttribute('aria-pressed',on);$('full').title=on?'返回工作區':'放大工作區';};
 $('locate').onclick=locate;
 new ResizeObserver(()=>{
   const r=canvas.getBoundingClientRect();
   if(!r.width||!r.height)return;
   sw=r.width;sh=r.height;hover=null;
   canvas.width=Math.round(sw*devicePixelRatio);canvas.height=Math.round(sh*devicePixelRatio);
   queue();
 }).observe($('stage'));
 const studio=MapLab.studio({job,modal,notify,redraw:queue,show:(data,reset)=>start(data,null,reset),
   changeLayer:img=>{terrain=img;refresh();},exportMap:()=>generatedExport(),
   clearFocus:i=>{pin=hover=null;if(i!=null&&ratio>1)center(i%world.w,Math.floor(i/world.w));else queue();},
   locate:i=>{pin={x:i%world.w,y:Math.floor(i/world.w)};ratio=Math.max(ratio,5);center(pin.x,pin.y);canvas.focus();}});
 studio.init();
})();
