/**
 * Inline HTML for the 3D Camera Angle Viewer
 * Features:
 * 1. BASED ON ORIGINAL CODE (Full visuals: Glows, Pulsing, Rings, Arcs)
 * 2. New: Lighter Background (#18181f)
 * 3. New: Chinese UI & Prompt Preview
 * 4. New: Drag & Drop Image Upload (Optimized: 500px Preview / 2000px Output)
 * 5. New: Camera View Toggle
 * 6. Fix: UI Overlays are now click-through (pointer-events: none)
 * 7. Fix: Visual scale COMPRESSED to fit 0-10 range inside the viewport
 */
export const VIEWER_HTML = `
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
            user-select: none;
        }

        body {
            width: 100%;
            height: 100vh;
            overflow: hidden;
            background: #18181f;
            font-family: "Microsoft YaHei", -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        }

        #container {
            width: 100%;
            height: 100%;
            position: relative;
        }

        #threejs-container {
            width: 100%;
            height: 100%;
        }

        /* 拖拽上传遮罩 */
        #drop-zone {
            position: absolute; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(233, 61, 130, 0.2); border: 2px dashed #E93D82;
            display: none; justify-content: center; align-items: center;
            color: #fff; font-size: 16px; font-weight: bold; pointer-events: none; z-index: 10;
            backdrop-filter: blur(4px);
        }
        body.dragging #drop-zone { display: flex; }

        /* 顶部工具栏 */
        .toolbar {
            position: absolute; top: 8px; left: 8px; right: 8px;
            display: flex; gap: 8px; z-index: 5;
            pointer-events: auto; /* 按钮必须可点击 */
        }
        .tool-btn {
            background: rgba(40, 40, 50, 0.9); border: 1px solid rgba(255, 255, 255, 0.15);
            color: #ddd; padding: 6px 10px; border-radius: 4px; font-size: 11px;
            cursor: pointer; transition: all 0.2s; flex: 1; text-align: center;
            display: flex; align-items: center; justify-content: center;
        }
        .tool-btn:hover { background: #E93D82; color: #fff; border-color: #E93D82; }
        .tool-btn.active { background: #E93D82; color: #fff; border-color: #E93D82; box-shadow: 0 0 10px rgba(233, 61, 130, 0.5); }
        #file-input { display: none; }

        /* 提示词预览 */
        #prompt-preview {
            position: absolute;
            top: 45px;
            left: 8px;
            right: 8px;
            background: rgba(20, 20, 25, 0.5);
            border: 1px solid rgba(233, 61, 130, 0.3);
            border-radius: 6px;
            padding: 8px 10px;
            font-size: 11px;
            color: #E93D82;
            backdrop-filter: blur(2px);
            font-family: 'Consolas', 'Monaco', monospace;
            word-break: break-all;
            line-height: 1.4;
            pointer-events: none; /* 允许鼠标穿透点击下方的3D手柄 */
            z-index: 4;
        }

        #info-panel {
            position: absolute;
            bottom: 8px;
            left: 8px;
            right: 8px;
            background: rgba(20, 20, 25, 0.5);
            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 6px;
            padding: 8px 12px;
            font-size: 11px;
            color: #e0e0e0;
            display: flex;
            justify-content: space-around;
            backdrop-filter: blur(2px);
            pointer-events: none; /* 允许鼠标穿透 */
            z-index: 4;
        }

        .param-item { text-align: center; }
        .param-label { color: #888; font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; }
        .param-value { color: #E93D82; font-weight: 600; font-size: 13px; }
        .param-value.elevation { color: #00FFD0; }
        .param-value.zoom { color: #FFB800; }
    </style>
</head>
<body>
    <div id="container">
        <div id="drop-zone">松开以加载图片</div>

        <div class="toolbar">
            <div class="tool-btn" onclick="document.getElementById('file-input').click()">📂 上传/拖拽图片</div>
            <div class="tool-btn" id="view-btn" onclick="toggleCameraView()">👁️ 切换视角</div>
            <input type="file" id="file-input" accept="image/*" onchange="handleFileSelect(this)">
        </div>

        <div id="threejs-container"></div>
        <div id="prompt-preview">front view, eye level, medium shot</div>
        
        <div id="info-panel">
            <div class="param-item">
                <div class="param-label">水平角度</div>
                <div class="param-value" id="h-value">0°</div>
            </div>
            <div class="param-item">
                <div class="param-label">垂直角度</div>
                <div class="param-value elevation" id="v-value">0°</div>
            </div>
            <div class="param-item">
                <div class="param-label">视距 (Zoom)</div>
                <div class="param-value zoom" id="z-value">5.0</div>
            </div>
        </div>
    </div>

    <script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>
    <script>
        // State
        let state = {
            azimuth: 0,
            elevation: 0,
            distance: 5,
            imageUrl: null
        };

        let threeScene = null;
        let isCameraView = false; // 视角状态
        let orbitCamPos = new THREE.Vector3(4, 3.5, 4); // 默认上帝视角位置

        // DOM Elements
        const container = document.getElementById('threejs-container');
        const hValueEl = document.getElementById('h-value');
        const vValueEl = document.getElementById('v-value');
        const zValueEl = document.getElementById('z-value');
        const promptPreviewEl = document.getElementById('prompt-preview');
        const viewBtn = document.getElementById('view-btn');

        // --- File Handling Logic ---

        function handleFileSelect(input) {
            if (input.files && input.files[0]) processFile(input.files[0]);
            input.value = '';
        }

        // 通用压缩函数
        function resizeImage(img, maxSize, type = 'image/png', quality = 0.9) {
            let width = img.width;
            let height = img.height;
            if (width > maxSize || height > maxSize) {
                if (width > height) {
                    height = Math.round(height * (maxSize / width));
                    width = maxSize;
                } else {
                    width = Math.round(width * (maxSize / height));
                    height = maxSize;
                }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);
            return canvas.toDataURL(type, quality);
        }

        // === 核心：图片处理逻辑 ===
        function processFile(file) {
            const reader = new FileReader();
            reader.onload = (e) => {
                const img = new Image();
                img.onload = () => {
                    const previewData = resizeImage(img, 500, 'image/jpeg', 0.7);
                    if(threeScene) threeScene.updateImage(previewData);
                    let outputData;
                    if (img.width <= 2000 && img.height <= 2000) {
                        outputData = e.target.result;
                    } else {
                        outputData = resizeImage(img, 2000, 'image/jpeg', 0.95); 
                    }
                    window.parent.postMessage({ type: 'IMAGE_UPLOADED', data: outputData }, '*');
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        }

        document.body.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
        document.body.addEventListener('dragleave', (e) => { 
            if (e.clientX === 0 && e.clientY === 0) document.body.classList.remove('dragging');
        });
        document.getElementById('drop-zone').addEventListener('dragleave', (e) => document.body.classList.remove('dragging'));
        document.body.addEventListener('drop', (e) => {
            e.preventDefault();
            document.body.classList.remove('dragging');
            if (e.dataTransfer.files && e.dataTransfer.files[0]) processFile(e.dataTransfer.files[0]);
        });

        // --- Prompt Logic ---
        function generatePromptPreview() {
            const h_angle = state.azimuth % 360;
            let h_direction;
            if (h_angle < 22.5 || h_angle >= 337.5) h_direction = "front view";
            else if (h_angle < 67.5) h_direction = "front-right view";
            else if (h_angle < 112.5) h_direction = "right side view";
            else if (h_angle < 157.5) h_direction = "back-right view";
            else if (h_angle < 202.5) h_direction = "back view";
            else if (h_angle < 247.5) h_direction = "back-left view";
            else if (h_angle < 292.5) h_direction = "left side view";
            else h_direction = "front-left view";

            let v_direction;
            if (state.elevation < -15) v_direction = "low angle";
            else if (state.elevation < 15) v_direction = "eye level";
            else if (state.elevation < 45) v_direction = "high angle";
            else if (state.elevation < 75) v_direction = "bird's eye view";
            else v_direction = "top-down view";

            let distance;
            if (state.distance < 2) distance = "close-up";
            else if (state.distance < 4) distance = "medium close-up";
            else if (state.distance < 6) distance = "medium shot";
            else if (state.distance < 8) distance = "medium-wide shot";
            else distance = "wide shot";

            return h_direction + ", " + v_direction + ", " + distance;
        }

        function updateDisplay() {
            hValueEl.textContent = Math.round(state.azimuth) + '°';
            vValueEl.textContent = Math.round(state.elevation) + '°';
            zValueEl.textContent = state.distance.toFixed(1);
            promptPreviewEl.textContent = generatePromptPreview();
        }

        function sendAngleUpdate() {
            window.parent.postMessage({
                type: 'ANGLE_UPDATE',
                horizontal: Math.round(state.azimuth),
                vertical: Math.round(state.elevation),
                zoom: Math.round(state.distance * 10) / 10
            }, '*');
        }

        // --- Three.js Logic ---
        function initThreeJS() {
            const width = container.clientWidth;
            const height = container.clientHeight;

            // Scene
            const scene = new THREE.Scene();
            scene.background = new THREE.Color(0x18181f);

            // Camera
            const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
            camera.position.copy(orbitCamPos);
            camera.lookAt(0, 0.3, 0);

            // Renderer
            const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
            renderer.setSize(width, height);
            renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
            container.appendChild(renderer.domElement);

            // Lighting
            const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
            scene.add(ambientLight);

            const mainLight = new THREE.DirectionalLight(0xffffff, 0.9);
            mainLight.position.set(5, 10, 5);
            scene.add(mainLight);

            const fillLight = new THREE.DirectionalLight(0xE93D82, 0.3);
            fillLight.position.set(-5, 5, -5);
            scene.add(fillLight);

            // Grid
            const gridHelper = new THREE.GridHelper(5, 20, 0x333344, 0x22222a);
            gridHelper.position.y = -0.01;
            scene.add(gridHelper);

            // Constants
            const CENTER = new THREE.Vector3(0, 0.5, 0);
            const AZIMUTH_RADIUS = 1.8;
            const ELEVATION_RADIUS = 1.4;
            const ELEV_ARC_X = -0.8;

            // Live values
            let liveAzimuth = state.azimuth;
            let liveElevation = state.elevation;
            let liveDistance = state.distance;

            // Subject
            const planeGeo = new THREE.PlaneGeometry(1.2, 1.2);
            const planeMat = new THREE.MeshBasicMaterial({ color: 0x3a3a4a, side: THREE.DoubleSide });
            const imagePlane = new THREE.Mesh(planeGeo, planeMat);
            imagePlane.position.copy(CENTER);
            scene.add(imagePlane);

            const frameGeo = new THREE.EdgesGeometry(planeGeo);
            const frameMat = new THREE.LineBasicMaterial({ color: 0xE93D82 });
            const imageFrame = new THREE.LineSegments(frameGeo, frameMat);
            imageFrame.position.copy(CENTER);
            scene.add(imageFrame);

            // Glow ring
            const glowRingGeo = new THREE.RingGeometry(0.55, 0.58, 64);
            const glowRingMat = new THREE.MeshBasicMaterial({
                color: 0xE93D82, transparent: true, opacity: 0.4, side: THREE.DoubleSide
            });
            const glowRing = new THREE.Mesh(glowRingGeo, glowRingMat);
            glowRing.position.set(0, 0.01, 0);
            glowRing.rotation.x = -Math.PI / 2;
            scene.add(glowRing);

            // Camera Indicator
            const indicatorGroup = new THREE.Group();
            scene.add(indicatorGroup);

            const camGeo = new THREE.ConeGeometry(0.15, 0.4, 4);
            const camMat = new THREE.MeshStandardMaterial({
                color: 0xE93D82, emissive: 0xE93D82, emissiveIntensity: 0.5, metalness: 0.8, roughness: 0.2
            });
            const cameraIndicator = new THREE.Mesh(camGeo, camMat);
            indicatorGroup.add(cameraIndicator);

            const camGlowGeo = new THREE.SphereGeometry(0.08, 16, 16);
            const camGlowMat = new THREE.MeshBasicMaterial({
                color: 0xff6ba8, transparent: true, opacity: 0.8
            });
            const camGlow = new THREE.Mesh(camGlowGeo, camGlowMat);
            indicatorGroup.add(camGlow);

            // Controls Group
            const controlsGroup = new THREE.Group();
            scene.add(controlsGroup);

            // Azimuth Controls
            const azRingGeo = new THREE.TorusGeometry(AZIMUTH_RADIUS, 0.04, 16, 100);
            const azRingMat = new THREE.MeshBasicMaterial({ color: 0xE93D82, transparent: true, opacity: 0.7 });
            const azimuthRing = new THREE.Mesh(azRingGeo, azRingMat);
            azimuthRing.rotation.x = Math.PI / 2; azimuthRing.position.y = 0.02;
            controlsGroup.add(azimuthRing);

            const azHandleGeo = new THREE.SphereGeometry(0.16, 32, 32);
            const azHandleMat = new THREE.MeshStandardMaterial({
                color: 0xE93D82, emissive: 0xE93D82, emissiveIntensity: 0.6, metalness: 0.3, roughness: 0.4
            });
            const azimuthHandle = new THREE.Mesh(azHandleGeo, azHandleMat);
            controlsGroup.add(azimuthHandle);

            const azGlowGeo = new THREE.SphereGeometry(0.22, 16, 16);
            const azGlowMat = new THREE.MeshBasicMaterial({ color: 0xE93D82, transparent: true, opacity: 0.2 });
            const azGlow = new THREE.Mesh(azGlowGeo, azGlowMat);
            controlsGroup.add(azGlow);

            // Elevation Controls
            const arcPoints = [];
            for (let i = 0; i <= 32; i++) {
                const angle = (-30 + (120 * i / 32)) * Math.PI / 180;
                arcPoints.push(new THREE.Vector3(
                    ELEV_ARC_X,
                    ELEVATION_RADIUS * Math.sin(angle) + CENTER.y,
                    ELEVATION_RADIUS * Math.cos(angle)
                ));
            }
            const arcCurve = new THREE.CatmullRomCurve3(arcPoints);
            const elArcGeo = new THREE.TubeGeometry(arcCurve, 32, 0.04, 8, false);
            const elArcMat = new THREE.MeshBasicMaterial({ color: 0x00FFD0, transparent: true, opacity: 0.8 });
            const elevationArc = new THREE.Mesh(elArcGeo, elArcMat);
            controlsGroup.add(elevationArc);

            const elHandleGeo = new THREE.SphereGeometry(0.16, 32, 32);
            const elHandleMat = new THREE.MeshStandardMaterial({
                color: 0x00FFD0, emissive: 0x00FFD0, emissiveIntensity: 0.6, metalness: 0.3, roughness: 0.4
            });
            const elevationHandle = new THREE.Mesh(elHandleGeo, elHandleMat);
            controlsGroup.add(elevationHandle);

            const elGlowGeo = new THREE.SphereGeometry(0.22, 16, 16);
            const elGlowMat = new THREE.MeshBasicMaterial({ color: 0x00FFD0, transparent: true, opacity: 0.2 });
            const elGlow = new THREE.Mesh(elGlowGeo, elGlowMat);
            controlsGroup.add(elGlow);

            // Distance Controls
            const distHandleGeo = new THREE.SphereGeometry(0.15, 32, 32);
            const distHandleMat = new THREE.MeshStandardMaterial({
                color: 0xFFB800, emissive: 0xFFB800, emissiveIntensity: 0.7, metalness: 0.5, roughness: 0.3
            });
            const distanceHandle = new THREE.Mesh(distHandleGeo, distHandleMat);
            controlsGroup.add(distanceHandle);

            const distGlowGeo = new THREE.SphereGeometry(0.22, 16, 16);
            const distGlowMat = new THREE.MeshBasicMaterial({ color: 0xFFB800, transparent: true, opacity: 0.25 });
            const distGlow = new THREE.Mesh(distGlowGeo, distGlowMat);
            controlsGroup.add(distGlow);

            let distanceTube = null;
            function updateDistanceLine(start, end) {
                if (distanceTube) controlsGroup.remove(distanceTube);
                const path = new THREE.LineCurve3(start, end);
                const tubeGeo = new THREE.TubeGeometry(path, 1, 0.025, 8, false);
                const tubeMat = new THREE.MeshBasicMaterial({ color: 0xFFB800, transparent: true, opacity: 0.8 });
                distanceTube = new THREE.Mesh(tubeGeo, tubeMat);
                controlsGroup.add(distanceTube);
            }

            // --- Update Visuals (Compressed Logic) ---
            function updateVisuals() {
                const azRad = (liveAzimuth * Math.PI) / 180;
                const elRad = (liveElevation * Math.PI) / 180;
                
                // 【视觉压缩修复】
                // 之前是 1.3 + val*0.35，最大值 4.8 跑出屏幕了。
                // 现在的逻辑：1.2 + val*0.22，最大值 3.4。
                // 这样即使 distance=10，视觉上它也还在屏幕黑框内。
                const visualDist = 1.2 + (liveDistance * 0.22);

                const camX = visualDist * Math.sin(azRad) * Math.cos(elRad);
                const camY = CENTER.y + visualDist * Math.sin(elRad);
                const camZ = visualDist * Math.cos(azRad) * Math.cos(elRad);
                const camPos = new THREE.Vector3(camX, camY, camZ);

                cameraIndicator.position.copy(camPos);
                cameraIndicator.lookAt(CENTER);
                cameraIndicator.rotateX(Math.PI / 2);
                camGlow.position.copy(cameraIndicator.position);

                // Azimuth Handle
                const azX = AZIMUTH_RADIUS * Math.sin(azRad);
                const azZ = AZIMUTH_RADIUS * Math.cos(azRad);
                azimuthHandle.position.set(azX, 0.16, azZ);
                azGlow.position.copy(azimuthHandle.position);

                // Elevation Handle
                const elY = CENTER.y + ELEVATION_RADIUS * Math.sin(elRad);
                const elZ = ELEVATION_RADIUS * Math.cos(elRad);
                elevationHandle.position.set(ELEV_ARC_X, elY, elZ);
                elGlow.position.copy(elevationHandle.position);

                // Distance Handle
                // 将手柄限制在连线的 20%~80% 处，防止它跑太远你抓不到
                const distT = 0.2 + (liveDistance / 10.0) * 0.6;
                distanceHandle.position.lerpVectors(CENTER, cameraIndicator.position, distT);
                distGlow.position.copy(distanceHandle.position);

                updateDistanceLine(CENTER.clone(), cameraIndicator.position.clone());
                glowRing.rotation.z += 0.005;

                if (isCameraView) {
                    camera.position.copy(camPos);
                    camera.lookAt(CENTER);
                    controlsGroup.visible = false;
                    indicatorGroup.visible = false;
                } else {
                    camera.position.copy(orbitCamPos);
                    camera.lookAt(CENTER);
                    controlsGroup.visible = true;
                    indicatorGroup.visible = true;
                }
            }

            updateVisuals();

            // Raycaster
            const raycaster = new THREE.Raycaster();
            const mouse = new THREE.Vector2();
            let isDragging = false;
            let dragTarget = null;
            let hoveredHandle = null;

            function getMousePos(event) {
                const rect = renderer.domElement.getBoundingClientRect();
                mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
                mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
            }

            function setHandleScale(handle, glow, scale) {
                handle.scale.setScalar(scale);
                if (glow) glow.scale.setScalar(scale);
            }

            function onPointerDown(event) {
                if (isCameraView) return;
                getMousePos(event);
                raycaster.setFromCamera(mouse, camera);

                const handles = [
                    { mesh: azimuthHandle, glow: azGlow, name: 'azimuth' },
                    { mesh: elevationHandle, glow: elGlow, name: 'elevation' },
                    { mesh: distanceHandle, glow: distGlow, name: 'distance' }
                ];

                for (const h of handles) {
                    if (raycaster.intersectObject(h.mesh).length > 0) {
                        isDragging = true;
                        dragTarget = h.name;
                        setHandleScale(h.mesh, h.glow, 1.3);
                        renderer.domElement.style.cursor = 'grabbing';
                        return;
                    }
                }
            }

            function onPointerMove(event) {
                if (isCameraView) return;
                getMousePos(event);
                raycaster.setFromCamera(mouse, camera);

                if (!isDragging) {
                    const handles = [
                        { mesh: azimuthHandle, glow: azGlow, name: 'azimuth' },
                        { mesh: elevationHandle, glow: elGlow, name: 'elevation' },
                        { mesh: distanceHandle, glow: distGlow, name: 'distance' }
                    ];

                    let foundHover = null;
                    for (const h of handles) {
                        if (raycaster.intersectObject(h.mesh).length > 0) {
                            foundHover = h;
                            break;
                        }
                    }

                    if (hoveredHandle && hoveredHandle !== foundHover) {
                        setHandleScale(hoveredHandle.mesh, hoveredHandle.glow, 1.0);
                    }

                    if (foundHover) {
                        setHandleScale(foundHover.mesh, foundHover.glow, 1.15);
                        renderer.domElement.style.cursor = 'grab';
                        hoveredHandle = foundHover;
                    } else {
                        renderer.domElement.style.cursor = 'default';
                        hoveredHandle = null;
                    }
                    return;
                }

                const plane = new THREE.Plane();
                const intersect = new THREE.Vector3();

                if (dragTarget === 'azimuth') {
                    plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0));
                    if (raycaster.ray.intersectPlane(plane, intersect)) {
                        let angle = Math.atan2(intersect.x, intersect.z) * (180 / Math.PI);
                        if (angle < 0) angle += 360;
                        liveAzimuth = Math.max(0, Math.min(360, angle));
                        state.azimuth = Math.round(liveAzimuth);
                        updateDisplay(); updateVisuals(); sendAngleUpdate();
                    }
                } else if (dragTarget === 'elevation') {
                    const elevPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), -ELEV_ARC_X);
                    if (raycaster.ray.intersectPlane(elevPlane, intersect)) {
                        const relY = intersect.y - CENTER.y;
                        const relZ = intersect.z;
                        let angle = Math.atan2(relY, relZ) * (180 / Math.PI);
                        angle = Math.max(-30, Math.min(90, angle));
                        liveElevation = angle;
                        state.elevation = Math.round(liveElevation);
                        updateDisplay(); updateVisuals(); sendAngleUpdate();
                    }
                } else if (dragTarget === 'distance') {
                    // 保持数值映射范围 0.1 ~ 10.0，但视觉上不再溢出
                    const newDist = 5 - mouse.y * 5; 
                    liveDistance = Math.max(0.1, Math.min(10.0, newDist));
                    state.distance = Math.round(liveDistance * 10) / 10;
                    updateDisplay(); updateVisuals(); sendAngleUpdate();
                }
            }

            function onPointerUp() {
                if (isDragging) {
                    const handles = [
                        { mesh: azimuthHandle, glow: azGlow },
                        { mesh: elevationHandle, glow: elGlow },
                        { mesh: distanceHandle, glow: distGlow }
                    ];
                    handles.forEach(h => setHandleScale(h.mesh, h.glow, 1.0));
                }
                isDragging = false;
                dragTarget = null;
                renderer.domElement.style.cursor = 'default';
            }

            renderer.domElement.addEventListener('mousedown', onPointerDown);
            renderer.domElement.addEventListener('mousemove', onPointerMove);
            renderer.domElement.addEventListener('mouseup', onPointerUp);
            renderer.domElement.addEventListener('mouseleave', onPointerUp);

            let time = 0;
            function animate() {
                requestAnimationFrame(animate);
                time += 0.01;
                const pulse = 1 + Math.sin(time * 2) * 0.03;
                camGlow.scale.setScalar(pulse);
                glowRing.rotation.z += 0.003;
                renderer.render(scene, camera);
            }
            animate();

            function onResize() {
                const w = container.clientWidth;
                const h = container.clientHeight;
                camera.aspect = w / h;
                camera.updateProjectionMatrix();
                renderer.setSize(w, h);
            }
            window.addEventListener('resize', onResize);

            threeScene = {
                syncFromState: () => {
                    liveAzimuth = state.azimuth;
                    liveElevation = state.elevation;
                    liveDistance = state.distance;
                    updateVisuals();
                    updateDisplay();
                },
                updateImage: (url) => {
                    if (url) {
                        const img = new Image();
                        if (!url.startsWith('data:')) {
                            img.crossOrigin = 'anonymous';
                        }
                        img.onload = () => {
                            const tex = new THREE.Texture(img);
                            tex.needsUpdate = true;
                            tex.encoding = THREE.sRGBEncoding;
                            planeMat.map = tex;
                            planeMat.color.set(0xffffff);
                            planeMat.needsUpdate = true;

                            const ar = img.width / img.height;
                            const maxSize = 1.5;
                            let scaleX, scaleY;
                            if (ar > 1) { scaleX = maxSize; scaleY = maxSize / ar; }
                            else { scaleY = maxSize; scaleX = maxSize * ar; }
                            imagePlane.scale.set(scaleX, scaleY, 1);
                            imageFrame.scale.set(scaleX, scaleY, 1);
                        };
                        img.src = url;
                    } else {
                        planeMat.map = null;
                        planeMat.color.set(0x3a3a4a);
                        planeMat.needsUpdate = true;
                        imagePlane.scale.set(1, 1, 1);
                        imageFrame.scale.set(1, 1, 1);
                    }
                }
            };
        }

        window.toggleCameraView = function() {
            isCameraView = !isCameraView;
            viewBtn.classList.toggle('active');
            viewBtn.innerText = isCameraView ? "🔙 返回编辑" : "👁️ 切换视角";
            if (threeScene) {
                threeScene.syncFromState();
            }
        };

        // Message handler
        window.addEventListener('message', (event) => {
            const data = event.data;

            if (data.type === 'INIT') {
                state.azimuth = data.horizontal || 0;
                state.elevation = data.vertical || 0;
                state.distance = data.zoom || 5;
                
                if (data.image_data && threeScene) {
                    const tempImg = new Image();
                    tempImg.onload = () => {
                         const smallTex = resizeImage(tempImg, 500, 'image/jpeg', 0.7);
                         threeScene.updateImage(smallTex);
                    };
                    tempImg.src = data.image_data;
                }
                
                if (threeScene) threeScene.syncFromState();
            } else if (data.type === 'SYNC_ANGLES') {
                state.azimuth = data.horizontal || 0;
                state.elevation = data.vertical || 0;
                state.distance = data.zoom || 5;
                if (threeScene) threeScene.syncFromState();
            }
        });

        // Initialize
        initThreeJS();
        updateDisplay();

        window.parent.postMessage({ type: 'VIEWER_READY' }, '*');
    </script>
</body>
</html>
`;