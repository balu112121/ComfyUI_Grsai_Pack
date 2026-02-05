
import sys
WEB_DIRECTORY = "./web"
NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]

print("\n" + "█"*60)
print(" 🍌 Grsai Banana Pack 正在加载 (Encrypted Mode)...")

try:
    
    # -----------------------------------------------------------
    from . import nodes    
    from . import banana2  

    
    if hasattr(nodes, "QwenMultiangleCameraNode"):
        NODE_CLASS_MAPPINGS["QwenMultiangleCameraNode"] = nodes.QwenMultiangleCameraNode
        NODE_DISPLAY_NAME_MAPPINGS["QwenMultiangleCameraNode"] = "3D 相机角度控制"

    
    if hasattr(banana2, "BananaPublicGeneratorNode"):
        NODE_CLASS_MAPPINGS["BananaPublicGeneratorNode"] = banana2.BananaPublicGeneratorNode
        NODE_DISPLAY_NAME_MAPPINGS["BananaPublicGeneratorNode"] = "🍌 香蕉2特价版"

    print(f" ✅ 加载成功！已注册节点: {list(NODE_CLASS_MAPPINGS.keys())}")

except ImportError as e:
    print("\n" + "!"*60)
    print(f" \033[31m[Grsai Pack Error] 加载失败！\033[0m")
    print(f" 无法找到适用于 Python {sys.version_info.major}.{sys.version_info.minor} 的 .pyd 文件")
    print(f" 错误详情: {e}")
    print("!"*60 + "\n")

print("█"*60 + "\n")