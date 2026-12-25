"""Import the two offline BoltPrompt collections into the site's local inspiration library."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import unicodedata
from zipfile import ZipFile


COLLECTIONS = {"创意广告品牌设计", "电商产品虚拟摄影"}
# This case is present in the archive but absent from its index and has no source tags.
SUPPLEMENTAL_TAGS = {"be3111ad7d": ["气泡膜", "表情符号", "透明材质", "三维渲染"]}
FORMATS = [
    ("电商主图与详情页", "电商主图|主图|白底|详情页|详情图|商品信息图|卖点图|产品参数"),
    ("品牌标志与视觉识别", "徽标|标志|商标|logo|品牌识别|品牌视觉系统|视觉识别|品牌指南|品牌手册"),
    ("包装与标签设计", "包装设计|包装盒|包装袋|套装包装|礼盒|标签设计|瓶贴|包装提案"),
    ("社交推广与活动", "社交媒体|小红书|开业|促销|social media|折扣|活动推广|sns|优惠券"),
    ("版式与广告组图", "网格|排版|拼贴|跨页|三联画|四格|系列海报|画册|多面板|横幅|杂志封面"),
    ("广告海报", "海报|招贴|poster|宣传画|主视觉|广告牌"),
    ("产品结构与材质", "爆炸图|拆解|剖面|材质|质感特写|微距|解构|剖视"),
    ("场景与陈列摄影", "平铺|陈列|货架|场景|橱窗|微缩|布景|生活方式|街拍"),
    ("产品精修与布光", "精修|修图|布光|打光|光位|去背景|抠图|重光"),
    ("人物与时尚大片", "模特|上身|穿搭|时尚大片|时装|人像|肖像"),
    ("插画与三维设计", "插画|卡通|三维|3d|等距|像素|渲染|拟物"),
]
INDUSTRIES = [
    ("美妆护肤", "护肤|香水|精华|面霜|彩妆|美妆|口红|化妆|防晒|睫毛|面膜|洗发|护发|粉底|skincare"),
    ("饮品与酒水", "饮料|饮品|果汁|咖啡|酒瓶|红酒|葡萄酒|啤酒|可乐|奶昔|奶茶|牛奶|汽水|抹茶|茶饮|威士忌|气泡水"),
    ("食品餐饮", "美食|食品|餐饮|甜品|冰淇淋|甜甜圈|蛋糕|汉堡|面包|甜点|水果|巧克力|零食|饼干|料理|披萨|早餐|方便面"),
    ("珠宝腕表", "珠宝|戒指|项链|手链|腕表|手表|首饰|耳环|钻石"),
    ("鞋服与配饰", "时尚|时装|运动鞋|服装|服饰|球鞋|眼镜|手袋|箱包|穿搭|皮包|运动服"),
    ("数码与家电", "科技产品|电子产品|手机|耳机|相机|键盘|电脑|数码|家电|音箱|游戏机"),
    ("汽车与出行", "汽车|轿车|跑车|摩托|奥迪|自行车|越野|保时捷|宝马"),
    ("家居与日用", "家具|家居|灯具|日用|沙发|清洁用品|厨具|床品|洗衣|香薰"),
    ("玩具与文创", "玩具|盲盒|玩偶|手办|积木|周边|文创|人偶"),
]


def classify(title, tags, collection):
    # Titles describe the deliverable. Use tags only when the title gives no match.
    def matches(rules):
        for field in (title, " ".join(tags)):
            found = [name for name, pattern in rules if re.search(pattern, field, re.I)]
            if found:
                return found
        return []
    formats = matches(FORMATS)
    category = next(iter(formats), "产品静物摄影" if collection == "电商产品虚拟摄影" else "商业广告创意")
    return category, list(dict.fromkeys([*matches(INDUSTRIES), *formats[1:], *tags]))


def normalized(text):
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


def collect(archives, output):
    media = output / "images"
    media.mkdir(parents=True, exist_ok=True)
    seen, entries, collections = {}, [], set()
    for filename in archives:
        with ZipFile(filename) as archive:
            directories = {}
            for member in archive.namelist():
                path = PurePosixPath(member)
                if path.suffix.lower() == ".webp":
                    directories.setdefault(path.parent, []).append(path.name)
            root = next(n for n in archive.namelist() if n.count("/") == 1 and n.endswith("/data.json"))
            index_rows = {root.rsplit("/", 1)[0] + "/" + row["meta_path"]: row for row in json.loads(archive.read(root))}
            for name in sorted(archive.namelist()):
                if not name.endswith("/meta.json"):
                    continue
                path = PurePosixPath(name)
                collection = path.parts[0]
                if collection not in COLLECTIONS:
                    raise ValueError(f"未知资料包 {collection}")
                collections.add(collection)
                data = json.loads(archive.read(name))
                index_row = index_rows.get(name, {})
                prompt = (data["prompt_origin"] or data["prompt_cn"]).strip()
                title = data["title"].strip()
                tags = list(dict.fromkeys([*data.get("tags", []), *index_row.get("model_tags", []), *SUPPLEMENTAL_TAGS.get(data["uuid"], [])]))
                category, tags = classify(title, tags, collection)
                gallery = []
                image_names = [PurePosixPath(p).name for p in index_row.get("imgs", [])]
                for image in dict.fromkeys([*image_names, *data["imgs"], *directories[path.parent]]):
                    raw = archive.read(str(path.parent / image))
                    if not raw:
                        print(f"跳过原包空文件 {path.parent / image}")
                        continue
                    if raw[:4] != b"RIFF" or raw[8:12] != b"WEBP" or int.from_bytes(raw[4:8], "little") + 8 != len(raw):
                        raise ValueError(f"预览图损坏 {path.parent / image}")
                    basename = hashlib.sha256(raw).hexdigest() + ".webp"
                    target = media / basename
                    if not target.exists():
                        target.write_bytes(raw)
                    url = "/material-library/marketing/images/" + basename
                    if url not in gallery:
                        gallery.append(url)
                if not prompt or not gallery:
                    raise ValueError(f"缺少提示词或配图 {name}")
                mode = "video" if re.search("转视频|镜头视频|视频广告脚本|动态视频|视频生成", title) else "image"
                key = (mode, normalized(prompt))
                author = data.get("author") or ""
                if key in seen:
                    entry = seen[key]
                    entry["gallery"] = list(dict.fromkeys(entry["gallery"] + gallery))
                    entry["tags"] = list(dict.fromkeys(entry["tags"] + [title, collection, category] + tags))
                    entry["credit"] = "、".join(dict.fromkeys(filter(None, [*entry["credit"].split("、"), author])))
                    continue
                entry = dict(id="marketing:" + data["uuid"], sourceId="marketing", title=title,
                             description=collection, category=category, mode=mode, prompt=prompt,
                             image=gallery[0], gallery=gallery, credit=author, tags=tags,
                             sourceUrl="https://bolt-series.cn/prompt/")
                if data["prompt_cn"] and data["prompt_cn"].strip() != prompt:
                    entry["promptZh"] = data["prompt_cn"].strip()
                seen[key] = entry
                entries.append(entry)
    if collections != COLLECTIONS:
        raise ValueError("请同时提供两份资料包")
    cards = {}
    for entry in entries:
        key = (entry["mode"], entry["image"])
        if key not in cards:
            cards[key] = entry
            continue
        card = cards[key]
        card.setdefault("variants", []).append({k: entry[k] for k in ("title", "prompt", "promptZh", "credit", "category", "description", "tags") if k in entry})
        card["gallery"] = list(dict.fromkeys(card["gallery"] + entry["gallery"]))
    # Only publish the index after every referenced image has been checked and written.
    index = output / "catalog.json"
    staging = index.with_suffix(".tmp")
    staging.write_text(json.dumps({"entries": list(cards.values())}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    staging.replace(index)
    print(f"{len(cards)} 张卡片，{len(entries)} 个提示词方案，{len({p for e in entries for p in e['gallery']})} 张独立配图")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path, nargs=2)
    parser.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[1] / "web/public/material-library/marketing")
    args = parser.parse_args()
    collect(args.archives, args.out)
