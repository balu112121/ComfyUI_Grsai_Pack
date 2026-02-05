import os
import requests
import torch
import numpy as np
import configparser
import time
import tempfile
import textwrap
import json
from PIL import Image, ImageDraw, ImageFont
from io import BytesIO
from concurrent.futures import ThreadPoolExecutor, as_completed

class BananaPublicGeneratorNode:
    def __init__(self):
        self.current_dir = os.path.dirname(os.path.abspath(__file__))
        self.config_path = os.path.join(self.current_dir, "config.ini")
        self.api_base_url = "https://grsai.dakka.com.cn"

    @classmethod
    def INPUT_TYPES(cls):
        inputs = {
            "required": {
                "获取key链接": ("STRING", {"default": "kgc.grsai.ai/zh", "multiline": False}),
                "api_key": ("STRING", {"default": "", "multiline": False, "placeholder": "请输入您的 API KEY"}),
                "prompt": ("STRING", {"multiline": True, "default": "masterpiece, best quality, 1girl"}),
                "model": (
                    [
                        "nano-banana-pro-vt", 
                        "nano-banana-pro", 
                        "nano-banana-fast",
                        "nano-banana-pro-cl",
                        "nano-banana-pro-vip",
                        "nano-banana-pro-4k-vip"
                    ],
                    {"default": "nano-banana-fast"}
                ),
                "batch_size": ("INT", {"default": 1, "min": 1, "max": 8}),
                "aspect_ratio": (["auto", "1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9"], {
                    "default": "auto"
                }),
            },
            "optional": {
                "seed": ("INT", {"default": -1}),
                "image_size": (["1K", "2K", "4K"], {"default": "1K"}),
                # 接收数据包
                "spatial_packet": ("SPATIAL_PACKET",), 
            }
        }
        for i in range(1, 15):
            inputs["optional"][f"image_{i}"] = ("IMAGE",)
        return inputs

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("images", "状态信息")
    FUNCTION = "generate"
    CATEGORY = "BananaAI/Public"

    def _get_error_img(self, msg):
        w, h = 100 , 100
        img = Image.new("RGB", (w, h), (255, 255, 255))
        draw = ImageDraw.Draw(img)
        lines = textwrap.wrap(msg, width=15)
        text_to_draw = "\n".join(lines)
        draw.multiline_text((w//2, h//2), text_to_draw, fill=(0, 0, 0), anchor="mm", align="center", spacing=10)
        return torch.from_numpy(np.array(img).astype(np.float32) / 255.0).unsqueeze(0)

    def save_key(self, api_key):
        if not api_key or len(api_key.strip()) < 5: return
        config = configparser.ConfigParser()
        config['AUTH'] = {'api_key': api_key.strip()}
        with open(self.config_path, 'w', encoding='utf-8') as f: config.write(f)

    def load_key(self):
        if os.path.exists(self.config_path):
            config = configparser.ConfigParser()
            config.read(self.config_path, encoding='utf-8')
            return config.get('AUTH', 'api_key', fallback="")
        return ""

    def _get_credits(self, api_key):
        try:
            url = f"{self.api_base_url}/client/openapi/getAPIKeyCredits"
            headers = {'Content-Type': 'application/json', 'Authorization': f'Bearer {api_key}'}
            res = requests.post(url, headers=headers, json={}, timeout=10)
            data = res.json()
            if data.get("code") == 0 and "data" in data:
                return str(data["data"].get("credits", "未知"))
            return "查询失败"
        except:
            return "网络错误"

    def generate(self, api_key, prompt, model, batch_size, aspect_ratio, seed=-1, image_size="1K", spatial_packet=None, **kwargs):
        start_time = time.time()
        error_msg = "API Key无效或余额不足，请检查设置"
        
        final_key = api_key.strip() or self.load_key()
        if final_key: self.save_key(final_key)
        if not final_key: return (self._get_error_img(error_msg), error_msg)

        # === 0. 处理空间数据包 ===
        final_prompt = prompt
        packet_image = None
        
        if spatial_packet:
            # 1. 提取 JSON 数据并转为字符串
            if "json_data" in spatial_packet:
                # compact separators 去除空格，保持紧凑
                json_str = json.dumps(spatial_packet["json_data"], separators=(',', ':'))
                trigger = spatial_packet.get("trigger_words", "")
                # 拼接：引导词 + JSON字符串 + 换行 + 原提示词
                final_prompt = f"{trigger}{json_str}\n{prompt}"
            
            # 2. 提取数据包中的图片
            if spatial_packet.get("image") is not None:
                packet_image = spatial_packet["image"]

        # === 1. 模型处理 ===
        api_model = model
        headers = {'Content-Type': 'application/json', 'Authorization': f'Bearer {final_key}'}

        # === 2. 分辨率参数处理 ===
        final_image_size = image_size
        if api_model == "nano-banana-pro-vip":
            if final_image_size == "4K": final_image_size = "2K"
        elif api_model == "nano-banana-pro-4k-vip":
            final_image_size = "4K"

        # === 3. 上传参考图 (优先级逻辑) ===
        ref_urls = []
        valid_tensors = []
        
        # 优先级1：数据包里的图 (插队到最前面)
        if packet_image is not None:
            valid_tensors.append(packet_image)
            
        # 优先级2：常规 image_1 到 image_14
        for i in range(1, 15):
            img = kwargs.get(f"image_{i}")
            if img is not None:
                valid_tensors.append(img)

        if valid_tensors:
            with ThreadPoolExecutor(max_workers=5) as up_ex:
                futures = [up_ex.submit(self._upload_image, final_key, t, self.api_base_url) for t in valid_tensors]
                ref_urls = [f.result() for f in as_completed(futures) if f.result()]

        all_tensors = []
        status_log = ""

        def execute_task(i):
            # 使用 final_prompt (包含 JSON)
            payload = {"model": api_model, "prompt": final_prompt, "aspectRatio": aspect_ratio, "urls": ref_urls, "shutProgress": True, "webHook": "-1"}
            if seed != -1: payload["seed"] = seed + i
            if "pro" in api_model: payload["imageSize"] = final_image_size
            
            try:
                res = requests.post(f"{self.api_base_url}/v1/draw/nano-banana", headers=headers, json=payload, timeout=60).json()
                if res.get("code") != 0: 
                    return None, f"ERR: {res.get('msg', '未知错误')}"
                
                task_id = res["data"]["id"]
                for _ in range(100):
                    time.sleep(3)
                    poll = requests.post(f"{self.api_base_url}/v1/draw/result", headers=headers, json={"id": task_id}).json()
                    if poll["data"]["status"] == "succeeded":
                        return self._url_to_tensor(poll["data"]["results"][0]["url"]), "OK"
                    elif poll["data"]["status"] == "failed": return None, "ERR"
                return None, "TIMEOUT"
            except: return None, "ERR"

        with ThreadPoolExecutor(max_workers=batch_size) as ex:
            results = [f.result() for f in as_completed([ex.submit(execute_task, i) for i in range(batch_size)])]
            for tensor, status in results:
                if tensor is not None: all_tensors.append(tensor)
                if status.startswith("ERR"): status_log = error_msg

        duration = round(time.time() - start_time, 2)
        current_credits = self._get_credits(final_key)
        
        base_info = f"任务耗时: {duration}s | 剩余积分: {current_credits}"
        final_info = f"{base_info}\n{status_log}" if status_log else f"{base_info}\n状态: 生成成功 (模式:{final_image_size})"

        if not all_tensors:
            return (self._get_error_img(error_msg), final_info)

        return (torch.cat(all_tensors, dim=0), final_info)

    def _upload_image(self, api_key, tensor, base_url):
        try:
            arr = np.clip(255. * tensor[0].cpu().numpy(), 0, 255).astype(np.uint8)
            with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
                Image.fromarray(arr).save(tf, format="PNG")
                temp_path = tf.name
            token_res = requests.post(f"{base_url}/client/resource/newUploadTokenZH", headers={'Authorization': f'Bearer {api_key}'}, json={"sux": "png"}).json()
            up_data = token_res["data"]
            with open(temp_path, "rb") as f: requests.post(up_data["url"], data={"token": up_data["token"], "key": up_data["key"]}, files={"file": f})
            os.unlink(temp_path)
            return f"{up_data['domain']}/{up_data['key']}"
        except: return None

    def _url_to_tensor(self, url):
        res = requests.get(url)
        img = Image.open(BytesIO(res.content)).convert('RGB')
        return torch.from_numpy(np.array(img).astype(np.float32) / 255.0).unsqueeze(0)