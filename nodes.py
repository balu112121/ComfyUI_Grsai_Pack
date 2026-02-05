import numpy as np
from PIL import Image
import base64
import io
import math
import torch
import json

class QwenMultiangleCameraNode:
    """
    3D Camera Angle Control Node (Stationary Subject Version)
    1. Uses "Spatial Quadrant" instead of "View" to describe target.
    2. Adds explicit "Subject remains stationary" constraint.
    3. JSON output remains intact for spatial control.
    """

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "水平旋转量": ("INT", {
                    "default": 0, "min": 0, "max": 360, "step": 1, "display": "slider",
                    "tooltip": "相对于原图旋转多少度。0=不旋转，180=转到对面。"
                }),
                "垂直角度": ("INT", {
                    "default": 0, "min": -90, "max": 90, "step": 1, "display": "slider"
                }),
                "视距": ("FLOAT", {
                    "default": 5.0, "min": 0.1, "max": 10.0, "step": 0.1, "display": "slider"
                }),
                "视场角_FOV": ("FLOAT", {
                    "default": 30.0, "min": 10.0, "max": 90.0, "step": 1.0, "display": "slider",
                    "tooltip": "Field of View"
                }),
                "聚焦高度_TargetY": ("FLOAT", {
                    "default": 0.5, "min": -10.0, "max": 20.0, "step": 0.01, "display": "number", 
                    "tooltip": "控制相机的聚焦点高度 (Target Y)"
                }),
                "初始图片视角": (["正视图 (Front)", "背视图 (Back)", "左视图 (Left)", "右视图 (Right)"], {
                    "default": "正视图 (Front)",
                    "tooltip": "告诉模型原图是哪一面，以便计算正确的绝对坐标。"
                }),
            },
            "optional": {
                "base64_image": ("STRING", {"default": "", "multiline": False, "hidden": True}),
            },
            "hidden": {
                "unique_id": "UNIQUE_ID",
            }
        }

    RETURN_TYPES = ("SPATIAL_PACKET",)
    RETURN_NAMES = ("数据包",)
    FUNCTION = "generate_prompt"
    CATEGORY = "image/multiangle"
    OUTPUT_NODE = True

    def generate_prompt(self, 水平旋转量, 垂直角度, 视距, 初始图片视角, 视场角_FOV=30.0, 聚焦高度_TargetY=0.5, base64_image="", unique_id=None):
        relative_angle = 水平旋转量
        vertical_angle = 垂直角度
        distance = float(视距)
        fov = float(视场角_FOV)
        
        # --- 1. 计算绝对坐标 (保持不变) ---
        offset_map = {
            "正视图 (Front)": 0,
            "右视图 (Right)": 90,
            "背视图 (Back)": 180,
            "左视图 (Left)": 270
        }
        base_angle = offset_map.get(初始图片视角, 0)
        absolute_angle = (base_angle + relative_angle) % 360

        target_x = 0.0
        target_y = float(聚焦高度_TargetY) 
        target_z = 0.0

        phi = math.radians(vertical_angle)
        theta = math.radians(absolute_angle)

        offset_y = distance * math.sin(phi)
        projected_distance_on_xz = distance * math.cos(phi)
        
        offset_x = projected_distance_on_xz * math.sin(theta)
        offset_z = projected_distance_on_xz * math.cos(theta)

        pos_x = target_x + offset_x
        pos_y = target_y + offset_y
        pos_z = target_z + offset_z

        # --- 2. 纯空间象限定义 (Spatial Definitions) ---
        # 彻底移除 "View" 词汇，改用几何术语
        if absolute_angle < 22.5 or absolute_angle >= 337.5: 
            spatial_desc = "Front Spatial Axis (0°)"
        elif absolute_angle < 67.5: 
            spatial_desc = "Front-Right Spatial Quadrant"
        elif absolute_angle < 112.5: 
            spatial_desc = "Right Spatial Axis (90°)"
        elif absolute_angle < 157.5: 
            spatial_desc = "Back-Right Spatial Quadrant"
        elif absolute_angle < 202.5: 
            spatial_desc = "Back Spatial Axis (180°)"
        elif absolute_angle < 247.5: 
            spatial_desc = "Back-Left Spatial Quadrant"
        elif absolute_angle < 292.5: 
            spatial_desc = "Left Spatial Axis (270°)"
        else: 
            spatial_desc = "Front-Left Spatial Quadrant"

        # 俯仰角定义
        if vertical_angle < -15: v_desc = "Low Elevation"
        elif vertical_angle < 15: v_desc = "Zero Elevation"
        elif vertical_angle < 45: v_desc = "High Elevation"
        else: v_desc = "Top-Down Vertical"

        # 原图描述 (仅作为参考起点)
        initial_desc_map = {
            "正视图 (Front)": "Front View",
            "右视图 (Right)": "Right Side View",
            "背视图 (Back)": "Back View",
            "左视图 (Left)": "Left Side View"
        }
        start_view_desc = initial_desc_map.get(初始图片视角, "Front View")

        # --- 3. 图像处理 ---
        image_tensor = None
        if base64_image and len(base64_image) > 20:
            try:
                if "," in base64_image:
                    _, encoded = base64_image.split(",", 1)
                else:
                    encoded = base64_image
                img_bytes = base64.b64decode(encoded)
                pil_img = Image.open(io.BytesIO(img_bytes)).convert("RGB")
                w, h = pil_img.size
                if max(w, h) > 2000:
                    ratio = 2000.0 / max(w, h)
                    new_size = (int(w * ratio), int(h * ratio))
                    pil_img = pil_img.resize(new_size, Image.LANCZOS)
                image_tensor = torch.from_numpy(np.array(pil_img).astype(np.float32) / 255.0).unsqueeze(0)
            except Exception as e:
                print(f"Image decode error: {e}")

        # --- 4. 构造 JSON (核心参数) ---
        json_content = {
            "position": {
                "x": pos_x, 
                "y": pos_y, 
                "z": pos_z
            },
            "target": {
                "x": target_x,
                "y": target_y,
                "z": target_z
            },
            "zoom": 1,
            "fov": fov,
            "cameraType": "perspective"
        }

        # --- 5. 提示词构建 (主体静止版) ---
        # 策略变化：
        # 1. Action: 强调 "Orbit camera around subject" (相机环绕主体转)。
        # 2. Target: 使用 "Spatial Quadrant" (空间象限)。
        # 3. Constraint: 新增 "Subject remains stationary" (主体保持静止)。
        
        trigger_text = (
            f"Input image shows {start_view_desc}. "
            f"Action: Orbit camera {relative_angle} degrees around the subject. "
            f"Target Camera Location: {spatial_desc}, {v_desc}. "
            f"Constraint: Subject remains stationary, do not rotate the subject. " # <--- 强约束
            f"Spatial Coordinates: x={round(pos_x, 2)}, y={round(pos_y, 2)}, z={round(pos_z, 2)}. "
            f"Simulated spatial rendering, scaling and camera type based on position information: "
        )

        spatial_packet = {
            "image": image_tensor,
            "json_data": json_content,
            "trigger_words": trigger_text
        }

        return {
            "ui": {"image_base64": [base64_image]}, 
            "result": (spatial_packet,)
        }

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        import time
        return time.time()

NODE_CLASS_MAPPINGS = {
    "QwenMultiangleCameraNode": QwenMultiangleCameraNode,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "QwenMultiangleCameraNode": "3D 相机角度控制",
}