module.exports=[54185,e=>{"use strict";var t=e.i(89171),r=e.i(54799),o=e.i(3235),i=e.i(6461);let n=(()=>{let e=[];for(let t=0;t<256;t++){let r=t;for(let e=0;e<8;e++)r=1&r?0xedb88320^r>>>1:r>>>1;e[t]=r>>>0}return e})();var a=e.i(79678);async function s(e){try{var s;let l,c,p,d,u,h,g,m,f=(0,a.getClientIp)(e),S=(0,a.checkRateLimit)(`maint_dl:${f}`,10,600);if(!S.success)return t.NextResponse.json({error:`Too many attempts. Please try again in ${S.resetSeconds} seconds.`},{status:429});let{password:E,webAppUrl:R}=await e.json()||{},P=process.env.MAINTENANCE_PASSWORD;if(!P||!function(e,t){if(!e||!t)return!1;let o=Buffer.from(e),i=Buffer.from(t);return o.length===i.length&&r.default.timingSafeEqual(o,i)}(E,P))return t.NextResponse.json({error:"Invalid maintenance password"},{status:401});if(!R||"string"!=typeof R)return t.NextResponse.json({error:"A valid Web App URL is required"},{status:400});let T=await (0,o.getSettings)(),w=T?.restaurantName?.trim()||"FlowPOS",A=(l=(s={webAppUrl:R,hotelName:w}).webAppUrl.trim().replace(/\/+$/,""),c=(s.hotelName||"YOUR HOTEL").trim().toUpperCase(),p=JSON.stringify({hotelName:c,webAppUrl:l,posUrl:`${l}/admin/pos`,ordersUrl:`${l}/admin/orders`,silentPrinting:!0,kioskPrintingMode:!0,generatedAt:new Date().toISOString()},null,2),d=`@echo off
setlocal enabledelayedexpansion
title ${c} - POS Billing Terminal
color 0b

echo =================================================================
echo             ${c} - POS BILLING DESKTOP CLIENT
echo =================================================================
echo.
echo Launching POS Billing in Isolated Silent Kiosk Printing mode...
echo Receipts and KOT will print instantly without any print popups!
echo Web App URL: ${l}/admin/pos
echo.

set "TARGET_URL=${l}/admin/pos"
set "USER_DATA=%LOCALAPPDATA%\\HotelPOS\\Profile"

REM 1. Try Google Chrome 64-bit
if exist "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

REM 2. Try Google Chrome 32-bit
if exist "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

REM 3. Try Microsoft Edge (Installed on every Windows 10 & 11)
if exist "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

if exist "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

REM Fallback
start msedge --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
exit /b
`,u=`@echo off
setlocal enabledelayedexpansion
title ${c} - Live Kitchen Orders Queue
color 0a

echo =================================================================
echo           ${c} - LIVE KITCHEN & ORDERS TERMINAL
echo =================================================================
echo.
echo Launching Live Orders in Silent Thermal Printing mode...
echo Web App URL: ${l}/admin/orders
echo.

set "TARGET_URL=${l}/admin/orders"
set "USER_DATA=%LOCALAPPDATA%\\HotelPOSOrders\\Profile"

REM 1. Try Google Chrome
if exist "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

if exist "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

REM 2. Try Microsoft Edge
if exist "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

if exist "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
    exit /b
)

REM Fallback
start msedge --kiosk-printing --user-data-dir="%USER_DATA%" --app="%TARGET_URL%"
exit /b
`,h=`@echo off
title ${c} - Printer Detector & Diagnostic
color 0e
cls

echo =================================================================
echo       ${c} - WINDOWS PRINTER DETECTOR & CONFIG
echo =================================================================
echo.
echo Scanning for all installed printers on this Windows machine...
echo.

powershell -NoProfile -Command "Write-Host '--- ALL DETECTED PRINTERS ---' -ForegroundColor Cyan; Get-Printer | Format-Table -Property Name, DriverName, PortName, Default; $def = (Get-Printer | Where-Object { $_.Default -eq $true }).Name; Write-Host ('[CURRENT DEFAULT PRINTER]: ' + $def) -ForegroundColor Green"

echo.
echo =================================================================
echo WHAT WOULD YOU LIKE TO DO?
echo  [1] Set a Thermal Printer as System Default
echo  [2] Print a Quick Test Ticket to Default Printer
echo  [3] Exit
echo =================================================================
echo.
set /p opt="Select an option (1, 2, or 3): "

if "%opt%"=="1" (
    echo.
    set /p pname="Type exact printer name from list above: "
    powershell -NoProfile -Command "(New-Object -ComObject WScript.Network).SetDefaultPrinter('%pname%')"
    echo.
    echo Successfully set '%pname%' as default printer!
    echo All POS receipts will now print to this thermal printer with zero popups.
    pause
    exit /b
)

if "%opt%"=="2" (
    echo.
    echo Sending test ticket...
    powershell -NoProfile -Command "$def = (Get-Printer | Where-Object { $_.Default -eq $true }).Name; Write-Host 'Printing test receipt to:' $def -ForegroundColor Cyan; '========================================\`r\`n          ${c} TEST TICKET\`r\`n========================================\`r\`nPrinter: ' + $def + '\`r\`nStatus: SILENT PRINTING READY\`r\`nTimestamp: ' + (Get-Date).ToString() + '\`r\`n========================================\`r\`n\`r\`n\`r\`n' | Out-Printer"
    echo.
    echo Test ticket printed! If paper fed properly, setup is complete.
    pause
    exit /b
)

exit /b
`,g=`@echo off
title ${c} - Desktop Shortcuts Installer
color 0b
cls

echo =================================================================
echo         ${c} - INSTALL DESKTOP APP SHORTCUTS
echo =================================================================
echo.
echo Creating Desktop and Start Menu shortcuts for this POS terminal...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command "$WshShell = New-Object -ComObject WScript.Shell; $Desktop = [Environment]::GetFolderPath('Desktop'); $AppDir = (Get-Item -Path .).FullName; $Shortcut1 = $WshShell.CreateShortcut(\\"$Desktop\\\\${c} - POS Billing.lnk\\"); $Shortcut1.TargetPath = \\"wscript.exe\\"; $Shortcut1.Arguments = \\"\\"\\"$AppDir\\\\Launch-POS-Billing.vbs\\"\\"\\"; $Shortcut1.WorkingDirectory = $AppDir; $Shortcut1.Description = \\"${c} POS Billing Desktop Client\\"; $Shortcut1.Save(); $Shortcut2 = $WshShell.CreateShortcut(\\"$Desktop\\\\${c} - Kitchen Orders.lnk\\"); $Shortcut2.TargetPath = \\"wscript.exe\\"; $Shortcut2.Arguments = \\"\\"\\"$AppDir\\\\Launch-Kitchen-Orders.vbs\\"\\"\\"; $Shortcut2.WorkingDirectory = $AppDir; $Shortcut2.Description = \\"${c} Kitchen & Live Orders\\"; $Shortcut2.Save(); Write-Host '✓ Created desktop shortcut: ${c} - POS Billing' -ForegroundColor Green; Write-Host '✓ Created desktop shortcut: ${c} - Kitchen Orders' -ForegroundColor Green"

echo.
echo =================================================================
echo INSTALLATION COMPLETE!
echo You can now launch POS directly from your Windows Desktop.
echo =================================================================
echo.
pause
`,m=`=================================================================
             ${c} - WINDOWS POS DESKTOP CLIENT
=================================================================

This package allows any Windows PC (Windows 10, Windows 11, POS Terminal)
to run ${c} POS with silent, direct thermal printing.

QUICK 3-STEP SETUP:
------------------
1. Extract this entire zip folder to your desired location 
   (e.g., C:\\${c}-POS or your Desktop).

2. Double-click "Printer-Setup-And-Detector.bat" 
   - It will list all installed printers on your Windows PC.
   - Choose option [1] to set your Thermal Receipt Printer (e.g. POS-80) as default.
   - Choose option [2] to verify with a test print ticket.

3. Double-click "Install-Desktop-Shortcuts.bat"
   - This creates 2 desktop shortcuts on your Windows screen:
     * "${c} - POS Billing" (For billing and settling tables)
     * "${c} - Kitchen Orders" (For kitchen queue and live orders)

HOW TO LAUNCH:
--------------
- Launch POS Billing: Double-click "Launch-POS-Billing.vbs" (or the Desktop shortcut)
- Launch Kitchen Orders: Double-click "Launch-Kitchen-Orders.vbs" (or the Desktop shortcut)

CONFIGURED TARGET URL:
----------------------
${l}
(If your website domain changes in the future, edit app-config.json or re-download)

FEATURES:
---------
- 100% Silent Instant Thermal Printing (Zero print preview popups)
- Dedicated native window without browser address bars
- Works on any Windows machine with Google Chrome or Microsoft Edge
`,function(e){let t=[],r=[],o=0,{time:a,date:s}=function(e=new Date){return{time:(31&e.getHours())<<11|(63&e.getMinutes())<<5|31&Math.floor(e.getSeconds()/2),date:(e.getFullYear()-1980&127)<<9|(e.getMonth()+1&15)<<5|31&e.getDate()}}();for(let l of e){let e="string"==typeof l.content?Buffer.from(l.content,"utf-8"):l.content,c=Buffer.from(l.path.replace(/\\/g,"/"),"utf-8"),p=i.default.deflateRawSync(e),d=p.length<e.length,u=d?p:e,h=8*!!d,g=function(e){let t=0xffffffff;for(let r=0;r<e.length;r++)t=t>>>8^n[(t^e[r])&255];return(0xffffffff^t)>>>0}(e),m=Buffer.alloc(30+c.length+u.length);m.writeUInt32LE(0x4034b50,0),m.writeUInt16LE(20,4),m.writeUInt16LE(0,6),m.writeUInt16LE(h,8),m.writeUInt16LE(a,10),m.writeUInt16LE(s,12),m.writeUInt32LE(g,14),m.writeUInt32LE(u.length,18),m.writeUInt32LE(e.length,22),m.writeUInt16LE(c.length,26),m.writeUInt16LE(0,28),c.copy(m,30),u.copy(m,30+c.length),t.push(m);let f=Buffer.alloc(46+c.length);f.writeUInt32LE(0x2014b50,0),f.writeUInt16LE(20,4),f.writeUInt16LE(20,6),f.writeUInt16LE(0,8),f.writeUInt16LE(h,10),f.writeUInt16LE(a,12),f.writeUInt16LE(s,14),f.writeUInt32LE(g,16),f.writeUInt32LE(u.length,20),f.writeUInt32LE(e.length,24),f.writeUInt16LE(c.length,28),f.writeUInt16LE(0,30),f.writeUInt16LE(0,32),f.writeUInt16LE(0,34),f.writeUInt16LE(0,36),f.writeUInt32LE(32,38),f.writeUInt32LE(o,42),c.copy(f,46),r.push(f),o+=m.length}let l=o,c=r.reduce((e,t)=>e+t.length,0),p=Buffer.alloc(22);return p.writeUInt32LE(0x6054b50,0),p.writeUInt16LE(0,4),p.writeUInt16LE(0,6),p.writeUInt16LE(e.length,8),p.writeUInt16LE(e.length,10),p.writeUInt32LE(c,12),p.writeUInt32LE(l,16),p.writeUInt16LE(0,20),Buffer.concat([...t,...r,p])}([{path:`${c}-POS-Client/server-url.txt`,content:`${l}/admin`},{path:`${c}-POS-Client/app-config.json`,content:p},{path:`${c}-POS-Client/Launch-POS-Billing.bat`,content:d},{path:`${c}-POS-Client/Launch-Kitchen-Orders.bat`,content:u},{path:`${c}-POS-Client/Launch-POS-Billing.vbs`,content:`Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
currentDir = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.Run "cmd /c """ & currentDir & "\\Launch-POS-Billing.bat""", 0, False
`},{path:`${c}-POS-Client/Launch-Kitchen-Orders.vbs`,content:`Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
currentDir = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.Run "cmd /c """ & currentDir & "\\Launch-Kitchen-Orders.bat""", 0, False
`},{path:`${c}-POS-Client/Printer-Setup-And-Detector.bat`,content:h},{path:`${c}-POS-Client/Install-Desktop-Shortcuts.bat`,content:g},{path:`${c}-POS-Client/README.txt`,content:m}])),C=`${w.replace(/[^a-zA-Z0-9_-]/g,"_")}_POS_Client.zip`;return new Response(new Uint8Array(A),{status:200,headers:{"Content-Type":"application/zip","Content-Disposition":`attachment; filename="${C}"`,"Content-Length":A.length.toString(),"Cache-Control":"no-store, no-cache, must-revalidate"}})}catch(e){return console.error("Error generating Windows POS package:",e),t.NextResponse.json({error:e.message||"Failed to build Windows POS app"},{status:500})}}async function l(){return t.NextResponse.json({error:"Method Not Allowed. POST with JSON body is strictly required to prevent credential exposure in URLs."},{status:405,headers:{Allow:"POST"}})}e.s(["GET",0,l,"POST",0,s],54185)},48420,e=>{"use strict";var t=e.i(47909),r=e.i(74017),o=e.i(96250),i=e.i(59756),n=e.i(61916),a=e.i(74677),s=e.i(69741),l=e.i(16795),c=e.i(87718),p=e.i(95169),d=e.i(47587),u=e.i(66012),h=e.i(70101),g=e.i(26937),m=e.i(10372),f=e.i(93695);e.i(52474);var S=e.i(220);let E=new t.AppRouteRouteModule({definition:{kind:r.RouteKind.APP_ROUTE,page:"/api/admin/download-pos-app/route",pathname:"/api/admin/download-pos-app",filename:"route",bundlePath:""},distDir:".next",relativeProjectDir:"",resolvedPagePath:"[project]/src/app/api/admin/download-pos-app/route.ts",nextConfigOutput:"",userland:()=>e.r(54185),...{}}),{workAsyncStorage:R,workUnitAsyncStorage:P,serverHooks:T}=E;async function w(e,t,o){o.requestMeta&&(0,i.setRequestMeta)(e,o.requestMeta),E.isDev&&(0,i.addRequestMeta)(e,"devRequestTimingInternalsEnd",process.hrtime.bigint());let R="/api/admin/download-pos-app/route";R=R.replace(/\/index$/,"")||"/";let P=await E.prepare(e,t,{srcPage:R,multiZoneDraftMode:!1});if(!P)return t.statusCode=400,t.end("Bad Request"),null==o.waitUntil||o.waitUntil.call(o,Promise.resolve()),null;let{buildId:T,deploymentId:w,params:A,nextConfig:C,parsedUrl:O,isDraftMode:L,prerenderManifest:x,routerServerContext:U,isOnDemandRevalidate:b,revalidateOnlyGenerated:D,resolvedPathname:I,clientReferenceManifest:v,serverActionsManifest:$}=P,y=(0,s.normalizeAppPath)(R),N=!!(x.dynamicRoutes[y]||x.routes[I]),k=async()=>((null==U?void 0:U.render404)?await U.render404(e,t,O,!1):t.end("This page could not be found"),null);if(N&&!L){let e=!!x.routes[I],t=x.dynamicRoutes[y];if(t&&!1===t.fallback&&!e){if(C.adapterPath)return await k();throw new f.NoFallbackError}}let _=null;!N||E.isDev||L||(_="/index"===(_=I)?"/":_);let F=!0===E.isDev||!N,W=N&&!F;$&&v&&(0,a.setManifestsSingleton)({page:R,clientReferenceManifest:v,serverActionsManifest:$});let G=e.method||"GET",M=(0,n.getTracer)(),H=M.getActiveScopeSpan(),B=!!(null==U?void 0:U.isWrappedByNextServer),K=!!(0,i.getRequestMeta)(e,"minimalMode"),j=(0,i.getRequestMeta)(e,"incrementalCache")||await E.getIncrementalCache(e,C,x,K);null==j||j.resetRequestCache(),globalThis.__incrementalCache=j;let q={params:A,previewProps:x.preview,renderOpts:{experimental:{authInterrupts:!!C.experimental.authInterrupts,useCacheTimeout:C.experimental.useCacheTimeout},cacheComponents:!!C.cacheComponents,validationLevel:C.experimental.instantInsights.validationLevel,supportsDynamicResponse:F,incrementalCache:j,hmrRefreshHash:(0,i.getRequestMeta)(e,"hmrRefreshHash"),cacheLifeProfiles:C.cacheLife,staticPageGenerationTimeout:C.staticPageGenerationTimeout,waitUntil:o.waitUntil,onClose:e=>{t.on("close",e)},onAfterTaskError:void 0,onInstrumentationRequestError:(t,r,o,i)=>E.onRequestError(e,t,o,i,U)},sharedContext:{buildId:T,deploymentId:w}},z=new l.NodeNextRequest(e),Y=new l.NodeNextResponse(t),V=c.NextRequestAdapter.fromNodeNextRequest(z,(0,c.signalFromNodeResponse)(t)),Q=async({previousCacheEntry:r})=>{try{if(!K&&b&&D&&!r)return t.statusCode=404,t.setHeader("x-nextjs-cache","REVALIDATED"),t.end("This page could not be found"),null;let i=await E.handle(V,q);e.fetchMetrics=q.renderOpts.fetchMetrics;let n=q.renderOpts.pendingWaitUntil;n&&o.waitUntil&&(o.waitUntil(n),n=void 0);let a=q.renderOpts.collectedTags;if(!N)return await (0,u.sendResponse)(z,Y,i,n),null;{let e=await i.blob(),t=(0,h.toNodeOutgoingHttpHeaders)(i.headers);a&&(t[m.NEXT_CACHE_TAGS_HEADER]=a),!t["content-type"]&&e.type&&(t["content-type"]=e.type);let r=void 0!==q.renderOpts.collectedRevalidate&&!(q.renderOpts.collectedRevalidate>=m.INFINITE_CACHE)&&q.renderOpts.collectedRevalidate,o=void 0===q.renderOpts.collectedExpire||q.renderOpts.collectedExpire>=m.INFINITE_CACHE?!1!==r&&r>0?C.expireTime:void 0:q.renderOpts.collectedExpire;return{value:{kind:S.CachedRouteKind.APP_ROUTE,status:i.status,body:Buffer.from(await e.arrayBuffer()),headers:t},cacheControl:{revalidate:r,expire:o}}}}catch(t){throw(null==r?void 0:r.isStale)&&await E.onRequestError(e,t,{routerKind:"App Router",routePath:R,routeType:"route",revalidateReason:(0,d.getRevalidateReason)({isStaticGeneration:W,isOnDemandRevalidate:b})},!1,U),t}},X=async(i,a)=>{try{var s,l;let i=await E.handleResponse({req:e,nextConfig:C,cacheKey:_,routeKind:r.RouteKind.APP_ROUTE,isFallback:!1,prerenderManifest:x,isRoutePPREnabled:!1,isOnDemandRevalidate:b,revalidateOnlyGenerated:D,responseGenerator:Q,waitUntil:o.waitUntil,isMinimalMode:K});if(!N)return;if((null==i||null==(s=i.value)?void 0:s.kind)!==S.CachedRouteKind.APP_ROUTE)throw Object.defineProperty(Error(`Invariant: app-route received invalid cache entry ${null==i||null==(l=i.value)?void 0:l.kind}`),"__NEXT_ERROR_CODE",{value:"E701",enumerable:!1,configurable:!0});K||t.setHeader("x-nextjs-cache",b?"REVALIDATED":i.isMiss?"MISS":i.isStale?"STALE":"HIT"),L&&t.setHeader("Cache-Control","private, no-cache, no-store, max-age=0, must-revalidate");let n=(0,h.fromNodeOutgoingHttpHeaders)(i.value.headers);K&&N||n.delete(m.NEXT_CACHE_TAGS_HEADER),!i.cacheControl||t.getHeader("Cache-Control")||n.get("Cache-Control")||n.set("Cache-Control",(0,g.getCacheControlHeader)(i.cacheControl)),await (0,u.sendResponse)(z,Y,new Response(i.value.body,{headers:n,status:i.value.status||200}));return}catch(t){if(t instanceof f.NoFallbackError||await E.onRequestError(e,t,{routerKind:"App Router",routePath:y,routeType:"route",revalidateReason:(0,d.getRevalidateReason)({isStaticGeneration:W,isOnDemandRevalidate:b})},!1,U),N)throw t;await (0,u.sendResponse)(z,Y,new Response(null,{status:500}));return}finally{(()=>{if(!i)return;let e=t.statusCode;i.setAttributes({"http.status_code":e,"next.rsc":!1}),e&&e>=500&&(i.setStatus({code:n.SpanStatusCode.ERROR}),i.setAttribute("error.type",e.toString()));let r=M.getRootSpanAttributes();if(!r)return;if(r.get("next.span_type")!==p.BaseServerSpan.handleRequest)return console.warn(`Unexpected root span type '${r.get("next.span_type")}'. Please report this Next.js issue https://github.com/vercel/next.js`);let o=r.get("next.route")||y,s=`${G} ${o}`;i.setAttributes({"next.route":o,"http.route":o,"next.span_name":s}),i.updateName(s),a&&a!==i&&(a.setAttribute("http.route",o),a.updateName(s))})()}};if(B&&H)await X(H,void 0);else{let t=M.getActiveScopeSpan();await M.withPropagatedContext(e.headers,()=>M.trace(p.BaseServerSpan.handleRequest,{spanName:`${G} ${R}`,kind:n.SpanKind.SERVER,attributes:{"http.method":G,"http.target":e.url}},e=>X(e,t)),void 0,!B)}}e.s(["handler",0,w,"patchFetch",0,function(){return(0,o.patchFetch)({workAsyncStorage:R,workUnitAsyncStorage:P})},"routeModule",0,E,"serverHooks",0,T,"workAsyncStorage",0,R,"workUnitAsyncStorage",0,P])}];

//# sourceMappingURL=_11av_t-._.js.map