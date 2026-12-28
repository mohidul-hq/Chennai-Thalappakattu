module.exports=[35137,e=>{"use strict";var t=e.i(89171),r=e.i(54799),o=e.i(3235),n=e.i(79678);async function i(e){try{let i=(0,n.getClientIp)(e),a=(0,n.checkRateLimit)(`maint_dl:${i}`,10,600);if(!a.success)return t.NextResponse.json({error:`Too many attempts. Please try again in ${a.resetSeconds} seconds.`},{status:429});let{password:s,webAppUrl:l}=await e.json().catch(()=>({}))||{},c=process.env.MAINTENANCE_PASSWORD;if(!c||!function(e,t){if(!e||!t)return!1;let o=Buffer.from(e),n=Buffer.from(t);return o.length===n.length&&r.default.timingSafeEqual(o,n)}(s,c))return t.NextResponse.json({error:"Invalid maintenance password"},{status:401});if(!l||"string"!=typeof l)return t.NextResponse.json({error:"A valid Web App URL is required"},{status:400});let u=await (0,o.getSettings)(),d=u?.restaurantName?.trim()||"FlowPOS",p=function(e){let t="http://localhost:3000";try{let r=new URL(e.webAppUrl||"http://localhost:3000");("http:"===r.protocol||"https:"===r.protocol)&&(t=r.origin+("/"!==r.pathname?r.pathname.replace(/\/+$/,""):""))}catch{t="http://localhost:3000"}let r=t.replace(/[^a-zA-Z0-9.:/_\-]/g,""),o=(e.hotelName||"Hotel POS").trim().replace(/[^a-zA-Z0-9_\- ]/g,"").trim()||"Hotel POS",n=o.replace(/\s+/g,"-");return`@echo off
setlocal enabledelayedexpansion
title ${o} - POS & Admin Terminal

:: =================================================================
:: ${o} - ALL-IN-ONE WINDOWS POS DESKTOP APP
:: =================================================================

set "APP_DIR=%LOCALAPPDATA%\\HotelPOS"
set "CONFIG_FILE=%APP_DIR%\\pos_config.ini"
set "PERMANENT_BAT=%APP_DIR%\\${n}-POS.bat"
set "EMBEDDED_URL=${r}"
set "HOTEL_NAME=${o}"

:: Check if user explicitly asked for setup reset
if "%1"=="--setup" (
    del "%CONFIG_FILE%" 2>nul
)

:: If already configured, launch immediately
if exist "%CONFIG_FILE%" (
    goto :LAUNCH_APP
)

:: -------------------------------------------------------------
:: FIRST-TIME 1-CLICK SETUP WIZARD (RUNS ONLY ONCE)
:: -------------------------------------------------------------
color 0b
cls
echo =================================================================
echo             %HOTEL_NAME% - 1-TIME POS SETUP WIZARD
echo =================================================================
echo.
echo Welcome! This setup runs only ONCE to configure your printer,
echo create your Desktop Shortcut, and set shortcut key [Ctrl+Alt+P].
echo.

if not exist "%APP_DIR%" mkdir "%APP_DIR%"

:: Save copy of this bat to permanent location
copy /y "%~f0" "%PERMANENT_BAT%" >nul 2>&1

:: [STEP 1/3] Web App Address
echo -----------------------------------------------------------------
echo [STEP 1/3] WEB APPLICATION ADDRESS
echo -----------------------------------------------------------------
echo Live Server URL: %EMBEDDED_URL%
echo.
set "TARGET_URL=%EMBEDDED_URL%"
set /p "USER_URL=Press ENTER to use this URL, or enter custom URL: "
if not "!USER_URL!"=="" set "TARGET_URL=!USER_URL!"

:: [STEP 2/3] Auto-Detect Installed Windows Printers
echo.
echo -----------------------------------------------------------------
echo [STEP 2/3] DETECTING INSTALLED PRINTERS
echo -----------------------------------------------------------------
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$printers = @(Get-CimInstance Win32_Printer); if (-not $printers) { $printers = @(Get-Printer) }; Write-Host '------------------------------------------------------------------' -ForegroundColor Cyan; Write-Host ' NO. | PRINTER NAME                        | STATUS' -ForegroundColor Cyan; Write-Host '------------------------------------------------------------------' -ForegroundColor Cyan; for ($i=0; $i -lt $printers.Count; $i++) { $p = $printers[$i]; $def = if ($p.Default) { '--> [CURRENT DEFAULT]' } else { '' }; Write-Host ((' [{0}]  {1,-35}  {2}') -f ($i+1), $p.Name, $def) -ForegroundColor $(if ($p.Default) {'Green'} else {'White'}) }; Write-Host '------------------------------------------------------------------' -ForegroundColor Cyan"
echo.
echo Choose your Thermal Receipt Printer (e.g. POS-80) for instant silent printing.
set /p "SELECTED_PRINTER=Enter printer number [1-9] or name (or press ENTER to keep default): "
if not "!SELECTED_PRINTER!"=="" (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$sel = '!SELECTED_PRINTER!'.Trim(); $printers = @(Get-CimInstance Win32_Printer); if ($sel -match '^\\d+$') { $idx = [int]$sel - 1; if ($idx -ge 0 -and $idx -lt $printers.Count) { $name = $printers[$idx].Name } } else { $name = $sel }; if ($name) { (New-Object -ComObject WScript.Network).SetDefaultPrinter($name); Write-Host ('✓ Set Default Printer: ' + $name) -ForegroundColor Green } else { Write-Host 'Keeping current default printer.' -ForegroundColor Yellow }"
)

:: [STEP 3/3] Create Desktop Shortcut with Hotkey Ctrl+Alt+P
echo.
echo -----------------------------------------------------------------
echo [STEP 3/3] CREATING DESKTOP SHORTCUT & SHORTCUT KEY
echo -----------------------------------------------------------------
echo.
set "TARGET_LAUNCH_BAT=%PERMANENT_BAT%"
if not exist "%PERMANENT_BAT%" set "TARGET_LAUNCH_BAT=%~f0"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$WshShell = New-Object -ComObject WScript.Shell; $Desktop = [Environment]::GetFolderPath('Desktop'); $Shortcut = $WshShell.CreateShortcut(\\"$Desktop\\%HOTEL_NAME% - POS Admin.lnk\\"); $Shortcut.TargetPath = \\"$env:TARGET_LAUNCH_BAT\\"; $Shortcut.WorkingDirectory = \\"$env:APP_DIR\\"; $Shortcut.Hotkey = 'Ctrl+Alt+P'; $Shortcut.Description = \\"%HOTEL_NAME% POS Billing & Admin Panel\\"; $Shortcut.Save(); Write-Host '✓ Created Desktop Shortcut: %HOTEL_NAME% - POS Admin' -ForegroundColor Green; Write-Host '✓ Assigned Global Shortcut Key: [Ctrl + Alt + P]' -ForegroundColor Cyan"

:: Save configuration
(
echo TARGET_URL=!TARGET_URL!
echo SETUP_COMPLETED=TRUE
echo PRINTER=!SELECTED_PRINTER!
) > "%CONFIG_FILE%"

echo.
echo =================================================================
echo SUCCESS: SETUP COMPLETE!
echo.
echo 1. Desktop Icon created: '%HOTEL_NAME% - POS Admin'
echo 2. Shortcut Key: Press [Ctrl + Alt + P] anytime to open!
echo 3. Silent Thermal Printing configured with zero popups!
echo.
echo Launching %HOTEL_NAME% POS & Admin Panel now...
echo =================================================================
timeout /t 2 >nul
goto :RUN_BROWSER

:: -------------------------------------------------------------
:: NORMAL LAUNCH (RUNS INSTANTLY ON EVERY SUBSEQUENT LAUNCH)
:: -------------------------------------------------------------
:LAUNCH_APP
for /f "tokens=1,* delims==" %%A in ('type "%CONFIG_FILE%" 2^>nul') do (
    if "%%A"=="TARGET_URL" set "TARGET_URL=%%B"
)
if "!TARGET_URL!"=="" set "TARGET_URL=%EMBEDDED_URL%"

:RUN_BROWSER
set "PROFILE_DIR=%APP_DIR%\\BrowserProfile"
set "FULL_URL=!TARGET_URL!/admin"

:: 1. Launch with Chrome 64-bit
if exist "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%PROFILE_DIR%" --app="!FULL_URL!"
    exit
)
:: 2. Launch with Chrome 32-bit
if exist "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%PROFILE_DIR%" --app="!FULL_URL!"
    exit
)
:: 3. Launch with Microsoft Edge 64-bit (Installed on all Windows 10/11)
if exist "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --kiosk-printing --user-data-dir="%PROFILE_DIR%" --app="!FULL_URL!"
    exit
)
if exist "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" --kiosk-printing --user-data-dir="%PROFILE_DIR%" --app="!FULL_URL!"
    exit
)

:: Fallback
start msedge --kiosk-printing --user-data-dir="%PROFILE_DIR%" --app="!FULL_URL!"
exit
`}({webAppUrl:l,hotelName:d}),h=`${d.replace(/[^a-zA-Z0-9_-]/g,"_")}-POS.bat`,E=p.replace(/\r?\n/g,"\r\n");return new Response(E,{status:200,headers:{"Content-Type":"application/x-bat; charset=utf-8","Content-Disposition":`attachment; filename="${h}"`,"Cache-Control":"no-store, no-cache, must-revalidate"}})}catch(e){return console.error("Error generating Windows POS bat file:",e),t.NextResponse.json({error:e.message||"Failed to generate Windows POS bat file"},{status:500})}}async function a(){return t.NextResponse.json({error:"Method Not Allowed. POST with JSON body is strictly required to prevent credential exposure in URLs."},{status:405,headers:{Allow:"POST"}})}e.s(["GET",0,a,"POST",0,i],35137)},28513,e=>{"use strict";var t=e.i(47909),r=e.i(74017),o=e.i(96250),n=e.i(59756),i=e.i(61916),a=e.i(74677),s=e.i(69741),l=e.i(16795),c=e.i(87718),u=e.i(95169),d=e.i(47587),p=e.i(66012),h=e.i(70101),E=e.i(26937),R=e.i(10372),P=e.i(93695);e.i(52474);var T=e.i(220);let A=new t.AppRouteRouteModule({definition:{kind:r.RouteKind.APP_ROUTE,page:"/api/admin/download-pos-bat/route",pathname:"/api/admin/download-pos-bat",filename:"route",bundlePath:""},distDir:".next",relativeProjectDir:"",resolvedPagePath:"[project]/src/app/api/admin/download-pos-bat/route.ts",nextConfigOutput:"",userland:()=>e.r(35137),...{}}),{workAsyncStorage:m,workUnitAsyncStorage:C,serverHooks:f}=A;async function g(e,t,o){o.requestMeta&&(0,n.setRequestMeta)(e,o.requestMeta),A.isDev&&(0,n.addRequestMeta)(e,"devRequestTimingInternalsEnd",process.hrtime.bigint());let m="/api/admin/download-pos-bat/route";m=m.replace(/\/index$/,"")||"/";let C=await A.prepare(e,t,{srcPage:m,multiZoneDraftMode:!1});if(!C)return t.statusCode=400,t.end("Bad Request"),null==o.waitUntil||o.waitUntil.call(o,Promise.resolve()),null;let{buildId:f,deploymentId:g,params:S,nextConfig:N,parsedUrl:_,isDraftMode:L,prerenderManifest:O,routerServerContext:U,isOnDemandRevalidate:I,revalidateOnlyGenerated:x,resolvedPathname:w,clientReferenceManifest:D,serverActionsManifest:v}=C,y=(0,s.normalizeAppPath)(m),$=!!(O.dynamicRoutes[y]||O.routes[w]),F=async()=>((null==U?void 0:U.render404)?await U.render404(e,t,_,!1):t.end("This page could not be found"),null);if($&&!L){let e=!!O.routes[w],t=O.dynamicRoutes[y];if(t&&!1===t.fallback&&!e){if(N.adapterPath)return await F();throw new P.NoFallbackError}}let b=null;!$||A.isDev||L||(b="/index"===(b=w)?"/":b);let H=!0===A.isDev||!$,M=$&&!H;v&&D&&(0,a.setManifestsSingleton)({page:m,clientReferenceManifest:D,serverActionsManifest:v});let k=e.method||"GET",G=(0,i.getTracer)(),W=G.getActiveScopeSpan(),B=!!(null==U?void 0:U.isWrappedByNextServer),q=!!(0,n.getRequestMeta)(e,"minimalMode"),j=(0,n.getRequestMeta)(e,"incrementalCache")||await A.getIncrementalCache(e,N,O,q);null==j||j.resetRequestCache(),globalThis.__incrementalCache=j;let K={params:S,previewProps:O.preview,renderOpts:{experimental:{authInterrupts:!!N.experimental.authInterrupts,useCacheTimeout:N.experimental.useCacheTimeout},cacheComponents:!!N.cacheComponents,validationLevel:N.experimental.instantInsights.validationLevel,supportsDynamicResponse:H,incrementalCache:j,hmrRefreshHash:(0,n.getRequestMeta)(e,"hmrRefreshHash"),cacheLifeProfiles:N.cacheLife,staticPageGenerationTimeout:N.staticPageGenerationTimeout,waitUntil:o.waitUntil,onClose:e=>{t.on("close",e)},onAfterTaskError:void 0,onInstrumentationRequestError:(t,r,o,n)=>A.onRequestError(e,t,o,n,U)},sharedContext:{buildId:f,deploymentId:g}},Z=new l.NodeNextRequest(e),z=new l.NodeNextResponse(t),Y=c.NextRequestAdapter.fromNodeNextRequest(Z,(0,c.signalFromNodeResponse)(t)),V=async({previousCacheEntry:r})=>{try{if(!q&&I&&x&&!r)return t.statusCode=404,t.setHeader("x-nextjs-cache","REVALIDATED"),t.end("This page could not be found"),null;let n=await A.handle(Y,K);e.fetchMetrics=K.renderOpts.fetchMetrics;let i=K.renderOpts.pendingWaitUntil;i&&o.waitUntil&&(o.waitUntil(i),i=void 0);let a=K.renderOpts.collectedTags;if(!$)return await (0,p.sendResponse)(Z,z,n,i),null;{let e=await n.blob(),t=(0,h.toNodeOutgoingHttpHeaders)(n.headers);a&&(t[R.NEXT_CACHE_TAGS_HEADER]=a),!t["content-type"]&&e.type&&(t["content-type"]=e.type);let r=void 0!==K.renderOpts.collectedRevalidate&&!(K.renderOpts.collectedRevalidate>=R.INFINITE_CACHE)&&K.renderOpts.collectedRevalidate,o=void 0===K.renderOpts.collectedExpire||K.renderOpts.collectedExpire>=R.INFINITE_CACHE?!1!==r&&r>0?N.expireTime:void 0:K.renderOpts.collectedExpire;return{value:{kind:T.CachedRouteKind.APP_ROUTE,status:n.status,body:Buffer.from(await e.arrayBuffer()),headers:t},cacheControl:{revalidate:r,expire:o}}}}catch(t){throw(null==r?void 0:r.isStale)&&await A.onRequestError(e,t,{routerKind:"App Router",routePath:m,routeType:"route",revalidateReason:(0,d.getRevalidateReason)({isStaticGeneration:M,isOnDemandRevalidate:I})},!1,U),t}},X=async(n,a)=>{try{var s,l;let n=await A.handleResponse({req:e,nextConfig:N,cacheKey:b,routeKind:r.RouteKind.APP_ROUTE,isFallback:!1,prerenderManifest:O,isRoutePPREnabled:!1,isOnDemandRevalidate:I,revalidateOnlyGenerated:x,responseGenerator:V,waitUntil:o.waitUntil,isMinimalMode:q});if(!$)return;if((null==n||null==(s=n.value)?void 0:s.kind)!==T.CachedRouteKind.APP_ROUTE)throw Object.defineProperty(Error(`Invariant: app-route received invalid cache entry ${null==n||null==(l=n.value)?void 0:l.kind}`),"__NEXT_ERROR_CODE",{value:"E701",enumerable:!1,configurable:!0});q||t.setHeader("x-nextjs-cache",I?"REVALIDATED":n.isMiss?"MISS":n.isStale?"STALE":"HIT"),L&&t.setHeader("Cache-Control","private, no-cache, no-store, max-age=0, must-revalidate");let i=(0,h.fromNodeOutgoingHttpHeaders)(n.value.headers);q&&$||i.delete(R.NEXT_CACHE_TAGS_HEADER),!n.cacheControl||t.getHeader("Cache-Control")||i.get("Cache-Control")||i.set("Cache-Control",(0,E.getCacheControlHeader)(n.cacheControl)),await (0,p.sendResponse)(Z,z,new Response(n.value.body,{headers:i,status:n.value.status||200}));return}catch(t){if(t instanceof P.NoFallbackError||await A.onRequestError(e,t,{routerKind:"App Router",routePath:y,routeType:"route",revalidateReason:(0,d.getRevalidateReason)({isStaticGeneration:M,isOnDemandRevalidate:I})},!1,U),$)throw t;await (0,p.sendResponse)(Z,z,new Response(null,{status:500}));return}finally{(()=>{if(!n)return;let e=t.statusCode;n.setAttributes({"http.status_code":e,"next.rsc":!1}),e&&e>=500&&(n.setStatus({code:i.SpanStatusCode.ERROR}),n.setAttribute("error.type",e.toString()));let r=G.getRootSpanAttributes();if(!r)return;if(r.get("next.span_type")!==u.BaseServerSpan.handleRequest)return console.warn(`Unexpected root span type '${r.get("next.span_type")}'. Please report this Next.js issue https://github.com/vercel/next.js`);let o=r.get("next.route")||y,s=`${k} ${o}`;n.setAttributes({"next.route":o,"http.route":o,"next.span_name":s}),n.updateName(s),a&&a!==n&&(a.setAttribute("http.route",o),a.updateName(s))})()}};if(B&&W)await X(W,void 0);else{let t=G.getActiveScopeSpan();await G.withPropagatedContext(e.headers,()=>G.trace(u.BaseServerSpan.handleRequest,{spanName:`${k} ${m}`,kind:i.SpanKind.SERVER,attributes:{"http.method":k,"http.target":e.url}},e=>X(e,t)),void 0,!B)}}e.s(["handler",0,g,"patchFetch",0,function(){return(0,o.patchFetch)({workAsyncStorage:m,workUnitAsyncStorage:C})},"routeModule",0,A,"serverHooks",0,f,"workAsyncStorage",0,m,"workUnitAsyncStorage",0,C])}];

//# sourceMappingURL=_0fzlzpq._.js.map