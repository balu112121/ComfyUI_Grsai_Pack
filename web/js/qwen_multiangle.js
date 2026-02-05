import { app } from "../../../../scripts/app.js";
import { VIEWER_HTML } from "./viewer_inline.js";

/**
 * ComfyUI Extension for Qwen Multiangle Camera Node
 * Modified to support Chinese UI, Drag & Drop Image Upload, and Hidden Widget Sync
 * Fixed: Circular dependency/infinite loop between Slider and 3D View
 */
app.registerExtension({
    name: "qwen.multiangle.camera",

    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name === "QwenMultiangleCameraNode") {
            const onNodeCreated = nodeType.prototype.onNodeCreated;

            nodeType.prototype.onNodeCreated = function () {
                const r = onNodeCreated ? onNodeCreated.apply(this, arguments) : undefined;
                const node = this;

                // 【修复核心 1】增加一个状态锁，用于判断当前是否正在处理来自 3D 视图的更新
                this.isUpdatingFrom3D = false;

                // 创建 iframe 用于显示 3D 视图
                const iframe = document.createElement("iframe");
                Object.assign(iframe.style, {
                    width: "100%",
                    height: "100%",
                    border: "none",
                    backgroundColor: "#0a0a0f",
                    borderRadius: "8px",
                    display: "block"
                });

                // 使用 blob URL 加载内联 HTML
                const blob = new Blob([VIEWER_HTML], { type: 'text/html' });
                const blobUrl = URL.createObjectURL(blob);
                iframe.src = blobUrl;

                // 添加 DOM Widget
                const widget = this.addDOMWidget("viewer", "CAMERA_3D_VIEW", iframe, {
                    getValue() { return ""; },
                    setValue(v) { }
                });

                widget.computeSize = function (width) {
                    const w = width || 320;
                    return [w, 360]; // 设置高度
                };

                widget.element = iframe;
                this._viewerReady = false;

                // --- 消息处理核心逻辑 ---
                const onMessage = (event) => {
                    if (event.source !== iframe.contentWindow) return;
                    const data = event.data;

                    if (data.type === 'VIEWER_READY') {
                        this._viewerReady = true;
                        
                        // iframe 准备好后，初始化发送当前 ComfyUI 的参数值
                        const hVal = node.widgets.find(w => w.name === "水平旋转量")?.value || 0; // 注意：nodes.py里是"水平旋转量"
                        const vVal = node.widgets.find(w => w.name === "垂直角度")?.value || 0;
                        const zVal = node.widgets.find(w => w.name === "视距")?.value || 5.0; // 注意：nodes.py里是"视距"
                        
                        // 读取隐藏的 base64 图片数据（如果有保存的话）恢复显示
                        const imgVal = node.widgets.find(w => w.name === "base64_image")?.value || "";

                        iframe.contentWindow.postMessage({
                            type: "INIT",
                            horizontal: hVal,
                            vertical: vVal,
                            zoom: zVal,
                            image_data: imgVal
                        }, "*");

                    } else if (data.type === 'ANGLE_UPDATE') {
                        // 【修复核心 2】上锁：表示接下来的数值变化是由 3D 视图引起的
                        this.isUpdatingFrom3D = true;

                        // 接收 3D 视图的操作，更新 ComfyUI 滑块
                        const setVal = (name, val) => {
                            const w = node.widgets.find(w => w.name === name);
                            if (w) {
                                // 检查数值是否真的变了，避免无意义更新
                                if (w.value !== val) {
                                    w.value = val;
                                    if (w.callback) w.callback(w.value, app.canvas, node, app.canvas.graph_mouse, {});
                                }
                            }
                        };
                        
                        // 注意：这里需要匹配 nodes.py 中的 INPUT_TYPES 名称
                        setVal("水平旋转量", data.horizontal);
                        setVal("垂直角度", data.vertical);
                        setVal("视距", data.zoom);
                        
                        // 标记画布变化，提示用户需要保存或运行
                        app.graph.setDirtyCanvas(true, true);

                        // 【修复核心 3】解锁：更新完成
                        this.isUpdatingFrom3D = false;

                    } else if (data.type === 'IMAGE_UPLOADED') {
                        const imgWidget = node.widgets.find(w => w.name === "base64_image");
                        if (imgWidget) {
                            imgWidget.value = data.data;
                        }
                    }
                };
                window.addEventListener('message', onMessage);

                // --- 监听滑块变化同步给 3D 视图 ---
                const origCallback = this.onWidgetChanged;
                this.onWidgetChanged = function (name, value, old_value, widget) {
                    if (origCallback) {
                        origCallback.apply(this, arguments);
                    }

                    // 【修复核心 4】检查锁：如果是 3D 视图导致的更新，不要再发回给 3D 视图
                    if (this.isUpdatingFrom3D) {
                        return;
                    }
                    
                    // 只有当 iframe 准备好，且变化的 Widget 是我们关注的角度参数时才发送
                    if (this._viewerReady && iframe.contentWindow) {
                        // 匹配 nodes.py 的名称
                        if (name === "水平旋转量" || name === "垂直角度" || name === "视距") {
                             const hVal = node.widgets.find(w => w.name === "水平旋转量")?.value;
                             const vVal = node.widgets.find(w => w.name === "垂直角度")?.value;
                             const zVal = node.widgets.find(w => w.name === "视距")?.value;
                             
                             iframe.contentWindow.postMessage({
                                type: "SYNC_ANGLES",
                                horizontal: hVal,
                                vertical: vVal,
                                zoom: zVal
                            }, "*");
                        }
                    }
                };

                // --- 运行完成后 (可选) ---
                const onExecuted = this.onExecuted;
                this.onExecuted = function (message) {
                    onExecuted?.apply(this, arguments);
                    if (message?.image_base64 && message.image_base64[0]) {
                         // 后端处理逻辑
                    }
                };

                // --- 清理工作 ---
                const originalOnRemoved = this.onRemoved;
                this.onRemoved = function () {
                    window.removeEventListener('message', onMessage);
                    if (iframe.src) {
                        URL.revokeObjectURL(iframe.src);
                    }
                    if (originalOnRemoved) {
                        originalOnRemoved.apply(this, arguments);
                    }
                };

                this.setSize([350, 520]);

                return r;
            };
        }
    }
});