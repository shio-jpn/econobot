"""銘柄の割安・割高の判断(2026-11-28 Shio「検索した銘柄の割安・割高具合を様々なデータを駆使して判断できるように」)

毎朝(時計が7:40ごろに起動)、決めた銘柄の一覧について、Yahoo のチャート(日足)と公開の時系列(バリュエーション・業績)を取り、
指標を計算し、業種の中央値と比べ、割安・割高を判断して理由を書き、1銘柄1ファイルの JSON と検索用の index.json を作る。
ログインの要らない公開の窓口だけを使う。AIは使わない(Geminiの枠に収まらないため。理由の文は数字から規則で組み立てる)。
設計は learn/DESIGN_STOCK.md。

使い方: python stocks.py <出力先のフォルダ>   (ワークフローが、そのフォルダを履歴の無いブランチ stock-data に置く)
"""
import json
import math
import os
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone

JST = timezone(timedelta(hours=9))
UA = "Mozilla/5.0 (compatible; econobot-stocks/1.0)"

# (ティッカー, 日本語名, 業種, 市場)
UNIVERSE = [
    # 米国: 半導体
    ("NVDA", "エヌビディア", "半導体", "us"), ("AMD", "AMD", "半導体", "us"), ("AVGO", "ブロードコム", "半導体", "us"),
    ("INTC", "インテル", "半導体", "us"), ("QCOM", "クアルコム", "半導体", "us"), ("TXN", "テキサス・インスツルメンツ", "半導体", "us"),
    ("MU", "マイクロン", "半導体", "us"), ("AMAT", "アプライド・マテリアルズ", "半導体", "us"), ("LRCX", "ラムリサーチ", "半導体", "us"),
    ("KLAC", "KLA", "半導体", "us"), ("ADI", "アナログ・デバイセズ", "半導体", "us"), ("MRVL", "マーベル", "半導体", "us"),
    ("ARM", "アーム", "半導体", "us"), ("TSM", "TSMC(ADR)", "半導体", "us"), ("ASML", "ASML(ADR)", "半導体", "us"),
    # 米国: ソフトウェア・IT
    ("MSFT", "マイクロソフト", "ソフトウェア", "us"), ("ORCL", "オラクル", "ソフトウェア", "us"), ("CRM", "セールスフォース", "ソフトウェア", "us"),
    ("ADBE", "アドビ", "ソフトウェア", "us"), ("NOW", "サービスナウ", "ソフトウェア", "us"), ("INTU", "インテュイット", "ソフトウェア", "us"),
    ("PLTR", "パランティア", "ソフトウェア", "us"), ("SNOW", "スノーフレイク", "ソフトウェア", "us"), ("PANW", "パロアルト", "ソフトウェア", "us"),
    ("CRWD", "クラウドストライク", "ソフトウェア", "us"), ("SHOP", "ショッピファイ", "ソフトウェア", "us"),
    ("AAPL", "アップル", "ハードウェア", "us"), ("CSCO", "シスコ", "ハードウェア", "us"), ("IBM", "IBM", "ハードウェア", "us"), ("DELL", "デル", "ハードウェア", "us"),
    # 米国: 通信・メディア
    ("GOOGL", "アルファベット", "通信・メディア", "us"), ("META", "メタ", "通信・メディア", "us"), ("NFLX", "ネットフリックス", "通信・メディア", "us"),
    ("DIS", "ディズニー", "通信・メディア", "us"), ("T", "AT&T", "通信・メディア", "us"), ("VZ", "ベライゾン", "通信・メディア", "us"),
    ("TMUS", "Tモバイル", "通信・メディア", "us"), ("CMCSA", "コムキャスト", "通信・メディア", "us"),
    # 米国: 一般消費財
    ("AMZN", "アマゾン", "一般消費財", "us"), ("TSLA", "テスラ", "一般消費財", "us"), ("HD", "ホーム・デポ", "一般消費財", "us"),
    ("MCD", "マクドナルド", "一般消費財", "us"), ("NKE", "ナイキ", "一般消費財", "us"), ("SBUX", "スターバックス", "一般消費財", "us"),
    ("LOW", "ロウズ", "一般消費財", "us"), ("BKNG", "ブッキング", "一般消費財", "us"), ("TJX", "TJX", "一般消費財", "us"),
    ("UBER", "ウーバー", "一般消費財", "us"), ("ABNB", "エアビーアンドビー", "一般消費財", "us"),
    # 米国: 生活必需品
    ("WMT", "ウォルマート", "生活必需品", "us"), ("COST", "コストコ", "生活必需品", "us"), ("PG", "P&G", "生活必需品", "us"),
    ("KO", "コカ・コーラ", "生活必需品", "us"), ("PEP", "ペプシコ", "生活必需品", "us"), ("PM", "フィリップ・モリス", "生活必需品", "us"),
    ("MO", "アルトリア", "生活必需品", "us"), ("MDLZ", "モンデリーズ", "生活必需品", "us"),
    # 米国: ヘルスケア
    ("LLY", "イーライリリー", "ヘルスケア", "us"), ("UNH", "ユナイテッドヘルス", "ヘルスケア", "us"), ("JNJ", "ジョンソン&ジョンソン", "ヘルスケア", "us"),
    ("MRK", "メルク", "ヘルスケア", "us"), ("ABBV", "アッヴィ", "ヘルスケア", "us"), ("PFE", "ファイザー", "ヘルスケア", "us"),
    ("TMO", "サーモフィッシャー", "ヘルスケア", "us"), ("ABT", "アボット", "ヘルスケア", "us"), ("AMGN", "アムジェン", "ヘルスケア", "us"),
    ("ISRG", "インテュイティブサージカル", "ヘルスケア", "us"), ("NVO", "ノボノルディスク(ADR)", "ヘルスケア", "us"),
    # 米国: 金融
    ("JPM", "JPモルガン", "金融", "us"), ("BAC", "バンク・オブ・アメリカ", "金融", "us"), ("WFC", "ウェルズ・ファーゴ", "金融", "us"),
    ("GS", "ゴールドマン・サックス", "金融", "us"), ("MS", "モルガン・スタンレー", "金融", "us"), ("C", "シティグループ", "金融", "us"),
    ("BRK-B", "バークシャー・ハサウェイ", "金融", "us"), ("V", "ビザ", "金融", "us"), ("MA", "マスターカード", "金融", "us"),
    ("AXP", "アメックス", "金融", "us"), ("BLK", "ブラックロック", "金融", "us"), ("SCHW", "チャールズ・シュワブ", "金融", "us"),
    ("COIN", "コインベース", "金融", "us"),
    # 米国: 資本財
    ("GE", "GEエアロスペース", "資本財", "us"), ("CAT", "キャタピラー", "資本財", "us"), ("BA", "ボーイング", "資本財", "us"),
    ("HON", "ハネウェル", "資本財", "us"), ("UPS", "UPS", "資本財", "us"), ("RTX", "RTX", "資本財", "us"),
    ("LMT", "ロッキード・マーチン", "資本財", "us"), ("DE", "ディア", "資本財", "us"), ("UNP", "ユニオン・パシフィック", "資本財", "us"),
    # 米国: エネルギー・素材・公益・不動産
    ("XOM", "エクソンモービル", "エネルギー", "us"), ("CVX", "シェブロン", "エネルギー", "us"), ("COP", "コノコフィリップス", "エネルギー", "us"),
    ("SLB", "SLB", "エネルギー", "us"), ("LIN", "リンデ", "素材", "us"), ("NEM", "ニューモント", "素材", "us"), ("FCX", "フリーポート", "素材", "us"),
    ("NEE", "ネクステラ", "公益", "us"), ("DUK", "デューク", "公益", "us"), ("SO", "サザン", "公益", "us"),
    ("PLD", "プロロジス", "不動産", "us"), ("AMT", "アメリカン・タワー", "不動産", "us"),
    # 日本
    ("7203.T", "トヨタ自動車", "自動車", "jp"), ("7267.T", "ホンダ", "自動車", "jp"), ("6902.T", "デンソー", "自動車", "jp"),
    ("5108.T", "ブリヂストン", "自動車", "jp"),
    ("6758.T", "ソニーグループ", "電機・精密", "jp"), ("6861.T", "キーエンス", "電機・精密", "jp"), ("6501.T", "日立製作所", "電機・精密", "jp"),
    ("6954.T", "ファナック", "電機・精密", "jp"), ("6594.T", "ニデック", "電機・精密", "jp"), ("6981.T", "村田製作所", "電機・精密", "jp"),
    ("6762.T", "TDK", "電機・精密", "jp"), ("6503.T", "三菱電機", "電機・精密", "jp"), ("6701.T", "NEC", "電機・精密", "jp"),
    ("7751.T", "キヤノン", "電機・精密", "jp"), ("7741.T", "HOYA", "電機・精密", "jp"), ("4543.T", "テルモ", "電機・精密", "jp"),
    ("8035.T", "東京エレクトロン", "半導体", "jp"), ("6857.T", "アドバンテスト", "半導体", "jp"), ("6920.T", "レーザーテック", "半導体", "jp"),
    ("6146.T", "ディスコ", "半導体", "jp"), ("6723.T", "ルネサス", "半導体", "jp"), ("4063.T", "信越化学", "化学", "jp"),
    ("4452.T", "花王", "化学", "jp"), ("4901.T", "富士フイルム", "化学", "jp"),
    ("9984.T", "ソフトバンクグループ", "情報通信", "jp"), ("9432.T", "NTT", "情報通信", "jp"), ("9433.T", "KDDI", "情報通信", "jp"),
    ("6702.T", "富士通", "情報通信", "jp"), ("4689.T", "LINEヤフー", "情報通信", "jp"), ("4385.T", "メルカリ", "情報通信", "jp"),
    ("8306.T", "三菱UFJ", "銀行・金融", "jp"), ("8316.T", "三井住友FG", "銀行・金融", "jp"), ("8411.T", "みずほFG", "銀行・金融", "jp"),
    ("8766.T", "東京海上", "銀行・金融", "jp"), ("8725.T", "MS&AD", "銀行・金融", "jp"), ("8591.T", "オリックス", "銀行・金融", "jp"),
    ("8604.T", "野村HD", "銀行・金融", "jp"),
    ("8058.T", "三菱商事", "商社", "jp"), ("8031.T", "三井物産", "商社", "jp"), ("8001.T", "伊藤忠商事", "商社", "jp"),
    ("8053.T", "住友商事", "商社", "jp"), ("8002.T", "丸紅", "商社", "jp"),
    ("6367.T", "ダイキン", "機械", "jp"), ("6273.T", "SMC", "機械", "jp"), ("7011.T", "三菱重工", "機械", "jp"),
    ("7012.T", "川崎重工", "機械", "jp"), ("6301.T", "コマツ", "機械", "jp"),
    ("9983.T", "ファーストリテイリング", "小売・サービス", "jp"), ("3382.T", "セブン&アイ", "小売・サービス", "jp"), ("8267.T", "イオン", "小売・サービス", "jp"),
    ("6098.T", "リクルート", "小売・サービス", "jp"), ("4661.T", "オリエンタルランド", "小売・サービス", "jp"),
    ("7974.T", "任天堂", "娯楽", "jp"), ("7832.T", "バンダイナムコ", "娯楽", "jp"),
    ("4502.T", "武田薬品", "医薬品", "jp"), ("4568.T", "第一三共", "医薬品", "jp"), ("4519.T", "中外製薬", "医薬品", "jp"),
    ("2914.T", "JT", "食品", "jp"), ("2802.T", "味の素", "食品", "jp"),
    ("9020.T", "JR東日本", "運輸", "jp"), ("9022.T", "JR東海", "運輸", "jp"), ("9101.T", "日本郵船", "運輸", "jp"), ("9104.T", "商船三井", "運輸", "jp"),
    ("5401.T", "日本製鉄", "素材・エネルギー", "jp"), ("1605.T", "INPEX", "素材・エネルギー", "jp"), ("9501.T", "東京電力", "素材・エネルギー", "jp"),
    ("8801.T", "三井不動産", "不動産", "jp"), ("8802.T", "三菱地所", "不動産", "jp"),
    # 日本: 主要銘柄の追加(2026-12-01 Shio「キオクシアなど主要国内銘柄が入っていない」)。半導体・電線・ゲーム・メガ金融の周辺など
    ("285A.T", "キオクシア", "半導体", "jp"), ("6526.T", "ソシオネクスト", "半導体", "jp"), ("7735.T", "SCREEN", "半導体", "jp"),
    ("6963.T", "ローム", "半導体", "jp"), ("4062.T", "イビデン", "半導体", "jp"), ("6525.T", "KOKUSAI ELECTRIC", "半導体", "jp"),
    ("3436.T", "SUMCO", "半導体", "jp"), ("6890.T", "フェローテック", "半導体", "jp"), ("7201.T", "日産自動車", "自動車", "jp"),
    ("7269.T", "スズキ", "自動車", "jp"), ("7270.T", "SUBARU", "自動車", "jp"), ("7261.T", "マツダ", "自動車", "jp"),
    ("7272.T", "ヤマハ発動機", "自動車", "jp"), ("6752.T", "パナソニック", "電機・精密", "jp"), ("6504.T", "富士電機", "電機・精密", "jp"),
    ("6506.T", "安川電機", "電機・精密", "jp"), ("6965.T", "浜松ホトニクス", "電機・精密", "jp"), ("7733.T", "オリンパス", "電機・精密", "jp"),
    ("6988.T", "日東電工", "電機・精密", "jp"), ("6971.T", "京セラ", "電機・精密", "jp"), ("6645.T", "オムロン", "電機・精密", "jp"),
    ("6479.T", "ミネベアミツミ", "電機・精密", "jp"), ("5802.T", "住友電工", "非鉄・電線", "jp"), ("5803.T", "フジクラ", "非鉄・電線", "jp"),
    ("5801.T", "古河電工", "非鉄・電線", "jp"), ("5713.T", "住友金属鉱山", "非鉄・電線", "jp"), ("5711.T", "三菱マテリアル", "非鉄・電線", "jp"),
    ("7013.T", "IHI", "機械", "jp"), ("6326.T", "クボタ", "機械", "jp"), ("6305.T", "日立建機", "機械", "jp"),
    ("6471.T", "日本精工", "機械", "jp"), ("8309.T", "三井住友トラスト", "銀行・金融", "jp"), ("8308.T", "りそなHD", "銀行・金融", "jp"),
    ("8697.T", "日本取引所", "銀行・金融", "jp"), ("8750.T", "第一生命HD", "銀行・金融", "jp"), ("8473.T", "SBI HD", "銀行・金融", "jp"),
    ("8601.T", "大和証券G", "銀行・金融", "jp"), ("7182.T", "ゆうちょ銀行", "銀行・金融", "jp"), ("6178.T", "日本郵政", "銀行・金融", "jp"),
    ("8630.T", "SOMPO HD", "銀行・金融", "jp"), ("9434.T", "ソフトバンク", "情報通信", "jp"), ("4755.T", "楽天グループ", "情報通信", "jp"),
    ("4307.T", "野村総合研究所", "情報通信", "jp"), ("4684.T", "オービック", "情報通信", "jp"), ("3659.T", "ネクソン", "娯楽", "jp"),
    ("9766.T", "コナミG", "娯楽", "jp"), ("9697.T", "カプコン", "娯楽", "jp"), ("9684.T", "スクウェア・エニックス", "娯楽", "jp"),
    ("8136.T", "サンリオ", "娯楽", "jp"), ("4503.T", "アステラス製薬", "医薬品", "jp"), ("4578.T", "大塚HD", "医薬品", "jp"),
    ("4523.T", "エーザイ", "医薬品", "jp"), ("4507.T", "塩野義製薬", "医薬品", "jp"), ("2502.T", "アサヒGHD", "食品", "jp"),
    ("2503.T", "キリンHD", "食品", "jp"), ("2801.T", "キッコーマン", "食品", "jp"), ("9843.T", "ニトリHD", "小売・サービス", "jp"),
    ("7936.T", "アシックス", "小売・サービス", "jp"), ("4911.T", "資生堂", "化学", "jp"), ("8113.T", "ユニ・チャーム", "化学", "jp"),
    ("9735.T", "セコム", "小売・サービス", "jp"), ("3099.T", "三越伊勢丹", "小売・サービス", "jp"), ("4612.T", "日本ペイント", "化学", "jp"),
    ("3402.T", "東レ", "化学", "jp"), ("3407.T", "旭化成", "化学", "jp"), ("4188.T", "三菱ケミカルG", "化学", "jp"),
    ("8015.T", "豊田通商", "商社", "jp"), ("5020.T", "ENEOS HD", "素材・エネルギー", "jp"), ("5019.T", "出光興産", "素材・エネルギー", "jp"),
    ("5411.T", "JFE HD", "素材・エネルギー", "jp"), ("9503.T", "関西電力", "素材・エネルギー", "jp"), ("9502.T", "中部電力", "素材・エネルギー", "jp"),
    ("9531.T", "東京ガス", "素材・エネルギー", "jp"), ("9201.T", "日本航空", "運輸", "jp"), ("9202.T", "ANA HD", "運輸", "jp"),
    ("9021.T", "JR西日本", "運輸", "jp"), ("9107.T", "川崎汽船", "運輸", "jp"), ("8830.T", "住友不動産", "不動産", "jp"),
    ("1925.T", "大和ハウス", "不動産", "jp"), ("1928.T", "積水ハウス", "不動産", "jp"),
    # 2026-12-03 Shio「入ってない銘柄があった。各セクターの主流系のものは追加」: 米国はS&P 100と人気の成長株を中心に業種ごとに、日本は建設などを足す
    ("ON", "オン・セミコンダクター", "半導体", "us"), ("NXPI", "NXPセミコンダクターズ", "半導体", "us"), ("MCHP", "マイクロチップ", "半導体", "us"),
    ("MPWR", "モノリシック・パワー", "半導体", "us"), ("LAES", "シールエスキュー(SEALSQ)", "半導体", "us"), ("SNPS", "シノプシス", "ソフトウェア", "us"), ("CDNS", "ケイデンス", "ソフトウェア", "us"),
    ("ADSK", "オートデスク", "ソフトウェア", "us"), ("WDAY", "ワークデイ", "ソフトウェア", "us"), ("DDOG", "データドッグ", "ソフトウェア", "us"),
    ("NET", "クラウドフレア", "ソフトウェア", "us"), ("ZS", "ゼットスケーラー", "ソフトウェア", "us"), ("FTNT", "フォーティネット", "ソフトウェア", "us"),
    ("MDB", "モンゴDB", "ソフトウェア", "us"), ("TEAM", "アトラシアン", "ソフトウェア", "us"), ("APP", "アップラビン", "ソフトウェア", "us"),
    ("MSTR", "ストラテジー", "ソフトウェア", "us"), ("SAP", "SAP(ADR)", "ソフトウェア", "us"), ("ACN", "アクセンチュア", "ソフトウェア", "us"),
    ("SMCI", "スーパー・マイクロ・コンピューター", "ハードウェア", "us"), ("ANET", "アリスタ・ネットワークス", "ハードウェア", "us"), ("HPE", "ヒューレット・パッカード・エンタープライズ", "ハードウェア", "us"),
    ("HPQ", "HP", "ハードウェア", "us"), ("WDC", "ウエスタンデジタル", "ハードウェア", "us"), ("STX", "シーゲイト", "ハードウェア", "us"),
    ("APH", "アンフェノール", "ハードウェア", "us"), ("GLW", "コーニング", "ハードウェア", "us"), ("SPOT", "スポティファイ", "通信・メディア", "us"),
    ("RBLX", "ロブロックス", "通信・メディア", "us"), ("TTWO", "テイクツー", "通信・メディア", "us"),
    ("CHTR", "チャーター", "通信・メディア", "us"), ("RDDT", "レディット", "通信・メディア", "us"),
    ("GM", "ゼネラル・モーターズ", "一般消費財", "us"), ("F", "フォード", "一般消費財", "us"), ("RIVN", "リビアン", "一般消費財", "us"),
    ("CMG", "チポトレ", "一般消費財", "us"), ("ORLY", "オライリー", "一般消費財", "us"), ("AZO", "オートゾーン", "一般消費財", "us"),
    ("MAR", "マリオット", "一般消費財", "us"), ("LULU", "ルルレモン", "一般消費財", "us"), ("DASH", "ドアダッシュ", "一般消費財", "us"),
    ("ROST", "ロス・ストアーズ", "一般消費財", "us"), ("BABA", "アリババ(ADR)", "一般消費財", "us"), ("PDD", "PDD(ADR)", "一般消費財", "us"),
    ("MELI", "メルカドリブレ", "一般消費財", "us"), ("CL", "コルゲート", "生活必需品", "us"), ("TGT", "ターゲット", "生活必需品", "us"),
    ("MNST", "モンスター・ビバレッジ", "生活必需品", "us"), ("KHC", "クラフト・ハインツ", "生活必需品", "us"), ("GIS", "ゼネラル・ミルズ", "生活必需品", "us"),
    ("KR", "クローガー", "生活必需品", "us"), ("KDP", "キューリグ・ドクターペッパー", "生活必需品", "us"), ("VRTX", "バーテックス", "ヘルスケア", "us"),
    ("REGN", "リジェネロン", "ヘルスケア", "us"), ("GILD", "ギリアド", "ヘルスケア", "us"), ("BMY", "ブリストル・マイヤーズ", "ヘルスケア", "us"),
    ("CVS", "CVSヘルス", "ヘルスケア", "us"), ("CI", "シグナ", "ヘルスケア", "us"), ("ELV", "エレバンス", "ヘルスケア", "us"),
    ("MDT", "メドトロニック", "ヘルスケア", "us"), ("SYK", "ストライカー", "ヘルスケア", "us"), ("BSX", "ボストン・サイエンティフィック", "ヘルスケア", "us"),
    ("DHR", "ダナハー", "ヘルスケア", "us"), ("ZTS", "ゾエティス", "ヘルスケア", "us"), ("HCA", "HCAヘルスケア", "ヘルスケア", "us"),
    ("MRNA", "モデルナ", "ヘルスケア", "us"), ("AZN", "アストラゼネカ(ADR)", "ヘルスケア", "us"), ("HOOD", "ロビンフッド", "金融", "us"),
    ("SOFI", "ソーファイ", "金融", "us"), ("PYPL", "ペイパル", "金融", "us"), ("XYZ", "ブロック", "金融", "us"),
    ("SPGI", "S&Pグローバル", "金融", "us"), ("CME", "CMEグループ", "金融", "us"), ("ICE", "インターコンチネンタル取引所", "金融", "us"),
    ("PGR", "プログレッシブ", "金融", "us"), ("CB", "チャブ", "金融", "us"), ("BX", "ブラックストーン", "金融", "us"),
    ("KKR", "KKR", "金融", "us"), ("APO", "アポロ", "金融", "us"), ("COF", "キャピタル・ワン", "金融", "us"),
    ("USB", "USバンコープ", "金融", "us"), ("PNC", "PNC", "金融", "us"), ("MCO", "ムーディーズ", "金融", "us"),
    ("ETN", "イートン", "資本財", "us"), ("MMM", "3M", "資本財", "us"), ("GD", "ジェネラル・ダイナミクス", "資本財", "us"),
    ("NOC", "ノースロップ・グラマン", "資本財", "us"), ("LHX", "L3ハリス", "資本財", "us"), ("FDX", "フェデックス", "資本財", "us"),
    ("CSX", "CSX", "資本財", "us"), ("WM", "ウェイスト・マネジメント", "資本財", "us"), ("VRT", "バーティブ", "資本財", "us"),
    ("PWR", "クアンタ・サービシズ", "資本財", "us"), ("GEV", "GEベルノバ", "資本財", "us"), ("EMR", "エマソン", "資本財", "us"),
    ("PH", "パーカー・ハネフィン", "資本財", "us"), ("ITW", "イリノイ・ツール・ワークス", "資本財", "us"), ("TT", "トレイン", "資本財", "us"),
    ("AXON", "アクソン", "資本財", "us"), ("RKLB", "ロケット・ラボ", "資本財", "us"), ("EOG", "EOGリソーシズ", "エネルギー", "us"),
    ("OXY", "オキシデンタル", "エネルギー", "us"), ("PSX", "フィリップス66", "エネルギー", "us"), ("MPC", "マラソン・ペトロリアム", "エネルギー", "us"),
    ("VLO", "バレロ", "エネルギー", "us"), ("KMI", "キンダー・モルガン", "エネルギー", "us"), ("WMB", "ウィリアムズ", "エネルギー", "us"),
    ("CCJ", "カメコ", "エネルギー", "us"), ("SHW", "シャーウィン・ウィリアムズ", "素材", "us"), ("APD", "エア・プロダクツ", "素材", "us"),
    ("ECL", "エコラボ", "素材", "us"), ("NUE", "ニューコア", "素材", "us"), ("DOW", "ダウ", "素材", "us"),
    ("SCCO", "サザン・コッパー", "素材", "us"), ("ALB", "アルベマール", "素材", "us"), ("MP", "MPマテリアルズ", "素材", "us"),
    ("CEG", "コンステレーション・エナジー", "公益", "us"), ("VST", "ビストラ", "公益", "us"), ("AEP", "アメリカン・エレクトリック・パワー", "公益", "us"),
    ("D", "ドミニオン", "公益", "us"), ("SRE", "センプラ", "公益", "us"), ("EXC", "エクセロン", "公益", "us"),
    ("OKLO", "オクロ", "公益", "us"), ("EQIX", "エクイニクス", "不動産", "us"), ("O", "リアルティ・インカム", "不動産", "us"),
    ("SPG", "サイモン・プロパティ", "不動産", "us"), ("WELL", "ウェルタワー", "不動産", "us"), ("DLR", "デジタル・リアルティ", "不動産", "us"),
    ("PSA", "パブリック・ストレージ", "不動産", "us"), ("CCI", "クラウン・キャッスル", "不動産", "us"),
    ("1801.T", "大成建設", "建設", "jp"), ("1812.T", "鹿島建設", "建設", "jp"), ("1802.T", "大林組", "建設", "jp"),
    ("1803.T", "清水建設", "建設", "jp"), ("1963.T", "日揮HD", "建設", "jp"), ("5201.T", "AGC", "建設", "jp"),
    ("5332.T", "TOTO", "建設", "jp"), ("7211.T", "三菱自動車", "自動車", "jp"), ("7259.T", "アイシン", "自動車", "jp"),
    ("6869.T", "シスメックス", "電機・精密", "jp"), ("7701.T", "島津製作所", "電機・精密", "jp"), ("6976.T", "太陽誘電", "電機・精密", "jp"),
    ("6753.T", "シャープ", "電機・精密", "jp"), ("6586.T", "マキタ", "機械", "jp"), ("6361.T", "荏原製作所", "機械", "jp"),
    ("6383.T", "ダイフク", "機械", "jp"), ("2413.T", "エムスリー", "情報通信", "jp"), ("4704.T", "トレンドマイクロ", "情報通信", "jp"),
    ("3778.T", "さくらインターネット", "情報通信", "jp"), ("6532.T", "ベイカレント", "情報通信", "jp"), ("4324.T", "電通グループ", "情報通信", "jp"),
    ("5253.T", "カバー", "娯楽", "jp"), ("4528.T", "小野薬品", "医薬品", "jp"), ("4151.T", "協和キリン", "医薬品", "jp"),
    ("2269.T", "明治HD", "食品", "jp"), ("2587.T", "サントリー食品", "食品", "jp"), ("9064.T", "ヤマトHD", "運輸", "jp"),
    ("9147.T", "NIPPON EXPRESS HD", "運輸", "jp"), ("2768.T", "双日", "商社", "jp"), ("3092.T", "ZOZO", "小売・サービス", "jp"),
    ("7453.T", "良品計画", "小売・サービス", "jp"), ("3088.T", "マツキヨココカラ", "小売・サービス", "jp"), ("7532.T", "パン・パシフィックHD", "小売・サービス", "jp"),
    ("2181.T", "パーソルHD", "小売・サービス", "jp"), ("8795.T", "T&D HD", "銀行・金融", "jp"), ("5406.T", "神戸製鋼所", "素材・エネルギー", "jp"),
    ("4005.T", "住友化学", "化学", "jp"), ("4183.T", "三井化学", "化学", "jp"),
]
BENCH = {"us": "SPY", "jp": "1306.T"}

# 人気のETF(2026-11-29 Shio「SOXXやSOXLなどの人気ETFも検索できるように」)
# ETFにはPERの時系列が無いので、中身に近い銘柄(上の一覧)のPER等から推計する。basket=推計に使う銘柄の集まり(None=利益で測れない)
# (ティッカー, 日本語名, 中身の説明, basket, レバレッジ, 元の指数のETF)
ETFS = [
    ("SPY", "SPDR S&P 500", "S&P 500", "sp", 1, None), ("VOO", "バンガード S&P 500", "S&P 500", "sp", 1, None),
    ("VTI", "バンガード 米国株式全体", "米国株全体", "sp", 1, None), ("DIA", "SPDR ダウ平均", "ダウ平均", "sp", 1, None),
    ("QQQ", "インベスコ QQQ(ナスダック100)", "ナスダック100", "nasdaq", 1, None), ("IWM", "iシェアーズ ラッセル2000", "米国小型株", None, 1, None),
    ("SOXX", "iシェアーズ 半導体", "米国の半導体株", "semi", 1, None), ("SMH", "ヴァンエック 半導体", "世界の半導体株", "semi", 1, None),
    ("XLK", "テクノロジー・セレクト", "米国のテクノロジー株", "tech", 1, None), ("XLF", "金融セレクト", "米国の金融株", "fin", 1, None),
    ("XLE", "エネルギー・セレクト", "米国のエネルギー株", "energy", 1, None), ("ARKK", "ARK イノベーション", "成長株(アクティブ)", None, 1, None),
    ("VYM", "バンガード 米国高配当", "米国の高配当株", "sp", 1, None), ("SCHD", "シュワブ 米国配当株", "米国の配当成長株", "sp", 1, None),
    ("EEM", "iシェアーズ 新興国株", "新興国株", None, 1, None), ("GLD", "SPDR ゴールド", "金(ゴールド)", None, 1, None),
    ("TLT", "iシェアーズ 米国債20年超", "米国の長期国債", None, 1, None),
    ("SOXL", "ディレクシオン 半導体ブル3倍", "米国の半導体株の3倍", "semi", 3, "SOXX"), ("SOXS", "ディレクシオン 半導体ベア3倍", "米国の半導体株の−3倍", "semi", -3, "SOXX"),
    ("TQQQ", "プロシェアーズ ウルトラプロQQQ", "ナスダック100の3倍", "nasdaq", 3, "QQQ"), ("SQQQ", "プロシェアーズ ウルトラプロ・ショートQQQ", "ナスダック100の−3倍", "nasdaq", -3, "QQQ"),
    ("SPXL", "ディレクシオン S&P 500 ブル3倍", "S&P 500の3倍", "sp", 3, "SPY"), ("TECL", "ディレクシオン テクノロジー・ブル3倍", "米国のテクノロジー株の3倍", "tech", 3, "XLK"),
    ("1306.T", "TOPIX連動型上場投信", "TOPIX", "jp", 1, None), ("1321.T", "日経225連動型上場投信", "日経平均", "jp", 1, None),
    ("1489.T", "日経高配当株50", "日本の高配当株", "jp", 1, None), ("1570.T", "日経レバレッジ指数ETF", "日経平均の2倍", "jp", 2, "1321.T"),
    ("1357.T", "日経ダブルインバース", "日経平均の−2倍", "jp", -2, "1321.T"), ("2558.T", "MAXIS 米国株式(S&P500)", "S&P 500(円建て)", "sp", 1, None),
]
BASKET = {   # 推計に使う銘柄の集まり(業種名か市場)
    "sp": lambda g: g[2] == "us", "jp": lambda g: g[2] == "jp",
    "semi": lambda g: g[2] == "us" and g[1] == "半導体",
    "tech": lambda g: g[2] == "us" and g[1] in ("半導体", "ソフトウェア", "ハードウェア"),
    "nasdaq": lambda g: g[2] == "us" and (g[3].get("exchangeName") or "") in ("NMS", "NGM", "NCM", "NAS"),   # ナスダックに上場している銘柄
    "fin": lambda g: g[2] == "us" and g[1] == "金融", "energy": lambda g: g[2] == "us" and g[1] == "エネルギー",
}
TS_TYPES = ["trailingPeRatio", "trailingForwardPeRatio", "trailingPegRatio", "trailingPbRatio", "trailingPsRatio",
            "trailingEnterprisesValueEBITDARatio", "trailingEnterprisesValueRevenueRatio", "trailingMarketCap",
            "quarterlyDilutedEPS", "quarterlyTotalRevenue", "annualTotalRevenue", "annualNetIncome", "annualFreeCashFlow",
            # 2026-12-08: 上の倍率・EPS・売上が返らなくなったため、自分で倍率を計算する材料
            "quarterlyNetIncome", "trailingNetIncome", "quarterlyOrdinarySharesNumber", "annualOrdinarySharesNumber",
            "quarterlyCommonStockEquity", "annualCommonStockEquity", "annualCashDividendsPaid",
            # 2026-12-10: 稼ぐ力(営業利益÷総資産)と利益の質(純利益と営業キャッシュフローの差÷総資産)
            "annualOperatingIncome", "quarterlyTotalAssets", "annualTotalAssets", "annualOperatingCashFlow"]
FIN_SECTORS = {"金融", "銀行・金融"}


# ---------- 取得 ----------
def _get(url, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=25) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:
            if i + 1 == tries:
                raise
            time.sleep(2 + 3 * i)


def fetch_chart(sym, rng="2y"):
    d = _get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}?range={rng}&interval=1d&events=div%7Csplit")
    r = d["chart"]["result"][0]
    # 配当の記録(2026-11-29): 直近1年の合計を、配当利回りの計算に使う
    r["meta"]["divs"] = sorted([[datetime.fromtimestamp(int(x["date"]), timezone.utc).strftime("%Y-%m-%d"), x["amount"]]
                                for x in ((r.get("events") or {}).get("dividends") or {}).values() if x.get("amount")])
    # 株式分割(2026-12-08): 株価は分割後の単位にそろっているが、決算の株数は分割前のまま。倍率の計算で株数をそろえる
    r["meta"]["splits"] = sorted([[datetime.fromtimestamp(int(x["date"]), timezone.utc).strftime("%Y-%m-%d"), x["numerator"] / x["denominator"]]
                                  for x in ((r.get("events") or {}).get("splits") or {}).values() if x.get("denominator")])
    q = r["indicators"]["quote"][0]
    rows = []
    for i, t in enumerate(r.get("timestamp") or []):
        c = q["close"][i]
        if c is None:
            continue
        dt = datetime.fromtimestamp(t + (r["meta"].get("gmtoffset") or 0), timezone.utc).strftime("%Y-%m-%d")
        rows.append([dt, q["open"][i], q["high"][i], q["low"][i], c, q["volume"][i] or 0])
    return r["meta"], drop_bad_ticks(rows)


def drop_bad_ticks(rows, lo=0.4, hi=2.5, k=5):
    """前後の終値の中央値から桁違いに離れた日(誤ったデータ)を除く。1321.T は2日だけ値が1/100になっていた(2026-10)。
    レバレッジ型の1日の大きな動き(±40%程度)は残る"""
    c = [r[4] for r in rows]
    out = []
    for i, r in enumerate(rows):
        nb = c[max(0, i - k):i] + c[i + 1:i + 1 + k]
        if len(nb) >= 4:
            m = sorted(nb)[len(nb) // 2]
            if m and not (lo <= r[4] / m <= hi):
                continue
        out.append(r)
    return out


def fetch_ts(sym, now=None):
    now = now or datetime.now(timezone.utc)
    p1, p2 = int((now - timedelta(days=365 * 6)).timestamp()), int(now.timestamp()) + 86400
    d = _get("https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/"
             f"{sym}?type={','.join(TS_TYPES)}&period1={p1}&period2={p2}")
    out, cur = {}, {}
    for r in d["timeseries"]["result"]:
        t = r["meta"]["type"][0]
        xs = [x for x in (r.get(t) or []) if x and x.get("reportedValue")]
        out[t] = [[x["asOfDate"], x["reportedValue"]["raw"]] for x in xs]
        if xs and xs[-1].get("currencyCode"):
            cur[t] = xs[-1]["currencyCode"]
    out["_cur"] = cur
    return out


LAG = 45   # 決算の数字が分かるまでの日数(過去の倍率の計算で、その時に分かっていた数字だけを使う)


def _days(a, b):
    return (datetime.strptime(b, "%Y-%m-%d") - datetime.strptime(a, "%Y-%m-%d")).days


def _known(series, d, lag=LAG):
    """d の時点で分かっていた最新の値(asOf + lag 日 <= d)"""
    v = None
    for a, x in sorted(series):
        if _days(a, d) >= lag:
            v = x
    return v


def _split_in_shares(ts, splits, divs, start=None):
    """決算の株数が、すでに分割後の単位にそろっているか。Yahoo は銘柄によって違う(キーエンスはそろっていない、東京海上はそろっている)。
    配当の支払い総額 ÷ 1株あたりの配当(株価と同じ分割後の単位)で今の単位の株数を出し、どちらに近いかで決める。分からなければ None"""
    sh = sorted((ts.get("quarterlyOrdinarySharesNumber") or []) + (ts.get("annualOrdinarySharesNumber") or []))
    if not splits or not sh:
        return None
    first = splits[0][0]
    # 1. 分割の前後に株数の点があれば、そこで跳ねていない(2倍未満)ならそろっている(KLA は10分割の前後とも約13億株)
    pre = [x for a, x in sh if a < first]
    post = [x for a, x in sh if a >= splits[-1][0]]
    if pre and post:
        return post[0] / pre[-1] < 2
    if not divs:
        return None
    for a, paid in sorted(ts.get("annualCashDividendsPaid") or [], reverse=True):
        if a >= first:
            continue
        if not start or _days(start, a) < 455:
            return None   # 日足(配当の記録)がその年度の分を覆っていない
        dps = sum(x for d, x in divs if 90 <= _days(d, a) < 455)   # その年度に支払われた配当の権利落ち日(支払いの2〜3か月前)
        n = _known(sh, a, 0)
        if not dps or not n or not paid:
            return None
        f = abs(paid) / dps / n
        k = 1.0
        for d, x in splits:
            if d > a:
                k *= x
        return abs(math.log(f)) < abs(math.log(f / k))
    return None


SHARE_CLASS = {"BRK-B": 1500}   # 決算の株数がA株の単位(B株1500株 = A株1株)


def derive_ts(ts, rows, cur=None, splits=None, divs=None, sym=None):
    """2026-12-08: Yahoo の時系列から PER・PBR・PSR・PEG・時価総額・EPS・売上が全銘柄で返らなくなり、
    判断が EV/EBITDA だけ(1要因)で「割安」「割高」の両端に偏っていた。残っている純利益・株数・自己資本と株価から計算し直す。
    PER = 株価 × 株数 ÷ 直近4四半期の純利益、PBR = 株価 × 株数 ÷ 自己資本。過去の倍率は2年の日足の各月末で、その時に分かっていた数字で計算。
    PSR の代わりに EV/売上(Yahoo が返す)の自分の過去を使う。決算の通貨が株価と違う(ADR)時は、株数の単位も違うので計算しない"""
    out = dict(ts)
    if ts.get("trailingPeRatio") or not rows:
        return out
    if not ts.get("trailingPsRatio") and ts.get("trailingEnterprisesValueRevenueRatio"):
        out["trailingPsRatio"] = ts["trailingEnterprisesValueRevenueRatio"]
        out["_ps_ev"] = True
    cc = set((ts.get("_cur") or {}).get(k) for k in ("quarterlyNetIncome", "annualNetIncome", "quarterlyOrdinarySharesNumber"))
    cc.discard(None)
    if cur and cc and cc != {cur}:
        out["_adr"] = True
        return out
    done = _split_in_shares(ts, splits, divs, rows[0][0])
    sh0 = sorted((ts.get("quarterlyOrdinarySharesNumber") or []) + (ts.get("annualOrdinarySharesNumber") or []))
    if done is None and sh0 and any(d > sh0[0][0] for d, _ in (splits or [])):
        out["_split_unknown"] = True   # 株数の単位が分からない時は、桁を誤るより計算しない
        return out

    def adj(a, x):   # asOf より後の分割の分だけ株数を増やす(株価の単位にそろえる)
        for d, k in ([] if done else (splits or [])):
            if d > a:
                x *= k
        return x
    sh = sorted([a, adj(a, x) * SHARE_CLASS.get(sym, 1)] for a, x in (ts.get("quarterlyOrdinarySharesNumber") or []) + (ts.get("annualOrdinarySharesNumber") or []))
    if len(sh) >= 3:   # ほかの点から桁違いに離れた株数は誤ったデータとして除く(ルネサスの直近が1/12になっていた)
        med = sorted(x for _, x in sh)[len(sh) // 2]
        sh = [p for p in sh if 0.5 <= p[1] / med <= 2]
    q = sorted(ts.get("quarterlyNetIncome") or [])
    ni = [(a, 0, x) for a, x in (ts.get("annualNetIncome") or [])]
    for i in range(3, len(q)):          # 連続した4四半期の合計
        if 250 <= _days(q[i - 3][0], q[i][0]) <= 290:
            ni.append((q[i][0], 1, sum(x[1] for x in q[i - 3:i + 1])))
    ni += [(a, 2, x) for a, x in (ts.get("trailingNetIncome") or [])]   # 同じ日付なら Yahoo の直近12か月を優先
    ni = [[a, x] for a, _, x in sorted(ni)]
    eq = sorted((ts.get("quarterlyCommonStockEquity") or []) or (ts.get("annualCommonStockEquity") or []))
    if not sh:
        return out
    out["_derived"] = True
    # 今の値: 発表済みの最新の数字(今日の時点では分かっている)
    d0, px0 = rows[-1][0], rows[-1][4]
    s0 = sh[-1][1]
    mcap = px0 * s0
    out["trailingMarketCap"] = [[d0, mcap]]
    pe_h, pb_h = [], []
    months = {}
    for r in rows[:-1]:
        months[r[0][:7]] = r
    for r in list(months.values())[:-1]:   # 各月末(今月は今の値で置く)
        s, n, e = _known(sh, r[0], 0), _known(ni, r[0]), _known(eq, r[0])
        if s and n and n > 0:
            pe_h.append([r[0], r[4] * s / n])
        if s and e and e > 0:
            pb_h.append([r[0], r[4] * s / e])
    if ni and ni[-1][1] > 0:
        pe_h.append([d0, mcap / ni[-1][1]])
    elif ni:
        out["_loss"] = True
    if eq and eq[-1][1] > 0:
        pb_h.append([d0, mcap / eq[-1][1]])
    out["trailingPeRatio"] = pe_h if (ni and ni[-1][1] > 0) else pe_h + [[d0, None]]
    out["_ni"] = ni   # 12か月分の純利益の点(利益の伸びの計算に使う。検証で日付で切れるよう系列で持つ)
    out["trailingPbRatio"] = pb_h
    # 1株あたりの純利益(四半期)。同じ日付の株数で割る
    if not ts.get("quarterlyDilutedEPS"):
        out["quarterlyDilutedEPS"] = [[a, x / _known(sh, a, 0)] for a, x in q if _known(sh, a, 0)]
    return out


def fetch_short_volume(days=5, now=None):
    """FINRA の日々の空売り出来高(全銘柄の1ファイル)。直近の数日の合計で、銘柄ごとの空売りの比率を返す。取れなければ空"""
    now = now or datetime.now(JST)
    tot, got = {}, 0
    d = now.date()
    for _ in range(12):
        d -= timedelta(days=1)
        if d.weekday() >= 5:
            continue
        try:
            req = urllib.request.Request(f"https://cdn.finra.org/equity/regsho/daily/CNMSshvol{d:%Y%m%d}.txt", headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=25) as r:
                txt = r.read().decode("utf-8", "ignore")
        except Exception:
            continue
        for line in txt.splitlines()[1:]:
            p = line.split("|")
            if len(p) < 5:
                continue
            try:
                s, v = int(float(p[2])), int(float(p[4]))
            except ValueError:
                continue
            a = tot.setdefault(p[1], [0, 0])
            a[0] += s
            a[1] += v
        got += 1
        if got >= days:
            break
    return {k: round(v[0] * 100 / v[1], 1) for k, v in tot.items() if v[1] > 0}, got


def fetch_earnings(days=60, now=None):
    """米国株の次の決算日(Nasdaq の公開の決算カレンダー。ログイン不要)。{ティッカー: [日付, 時間帯]}。取れなければ空"""
    now = now or datetime.now(JST)
    out, ok = {}, 0
    import options as O
    hdr = O.NASDAQ_HDR
    tl = {"time-after-hours": "引け後", "time-pre-market": "寄り付き前"}
    d = now.date()
    for i in range(days):
        day = d + timedelta(days=i)
        if day.weekday() >= 5:
            continue
        try:
            js = json.loads(O._get(f"https://api.nasdaq.com/api/calendar/earnings?date={day:%Y-%m-%d}", hdr, timeout=20).decode("utf-8"))
        except Exception:
            if ok == 0 and i >= 3:
                break   # 最初の数日が取れなければ、窓口が使えないとみてやめる
            continue
        ok += 1
        for row in ((js.get("data") or {}).get("rows") or []):
            sym = (row.get("symbol") or "").strip().replace(".", "-")
            if sym and sym not in out:
                out[sym] = [day.isoformat(), tl.get(row.get("time") or "", "")]
        time.sleep(0.3)
    return out, ok


# ---------- 判断の答え合わせ(2026-11-29) ----------
HIST_KEEP = 300   # 日数


def hist_record(hist, stocks):
    """今日の判断と終値を記録する(銘柄ごとの最新の日足の日付で)。同じ日は置き換える"""
    days = hist.setdefault("days", {})
    for sym, d in stocks.items():
        j, i = d.get("judge") or {}, d.get("ind") or {}
        if not j.get("label") or i.get("last") is None or (d.get("lev") not in (None, 1)):
            continue
        days.setdefault(i.get("date"), {})[sym] = [j["label"], j.get("score"), i["last"]]
    for k in sorted(days)[:-HIST_KEEP]:
        del days[k]
    return hist


def hist_evaluate(hist, closes, bench, horizons=(20, 60)):
    """判断した日から h 営業日後の騰落を、同じ期間の指数(米国=SPY、日本=TOPIXのETF)と比べる。
    割安と判断した銘柄が指数を上回れば的中、割高と判断した銘柄が下回れば的中。closes={sym: [(日付, 終値)...]}"""
    out = {"since": min(hist.get("days") or {"": 0}) or None, "n_days": len(hist.get("days") or {})}
    per = {}
    for h in horizons:
        agg = {}
        for day, recs in (hist.get("days") or {}).items():
            for sym, (label, score, px) in recs.items():
                cs = closes.get(sym)
                if not cs:
                    continue
                dates = [c[0] for c in cs]
                if day not in dates:
                    continue
                k = dates.index(day)
                if k + h >= len(cs):
                    continue
                r = cs[k + h][1] / cs[k][1] - 1
                bc = bench.get("jp" if sym.endswith(".T") else "us") or []
                bd = {c[0]: c[1] for c in bc}
                if day not in bd or cs[k + h][0] not in bd:
                    continue
                ex = (r - (bd[cs[k + h][0]] / bd[day] - 1)) * 100
                a = agg.setdefault(label, {"n": 0, "sum": 0.0, "hit": 0})
                a["n"] += 1
                a["sum"] += ex
                a["hit"] += 1 if (ex > 0 if "割安" in label else ex < 0 if "割高" in label else abs(ex) < 3) else 0
                per.setdefault(sym, []).append([day, h, label, round(ex, 1)])
        out[f"h{h}"] = {k: {"n": v["n"], "avg": round(v["sum"] / v["n"], 2), "hit": round(v["hit"] * 100 / v["n"])} for k, v in agg.items()}
    return out, per


# ---------- 計算 ----------
def _last(xs):
    return xs[-1][1] if xs else None


def sma(c, n):
    return sum(c[-n:]) / n if len(c) >= n else None


def rsi(c, n=14):
    if len(c) <= n:
        return None
    g = l = 0.0
    for i in range(1, n + 1):
        d = c[i] - c[i - 1]
        g += max(d, 0)
        l += max(-d, 0)
    g, l = g / n, l / n
    for i in range(n + 1, len(c)):
        d = c[i] - c[i - 1]
        g = (g * (n - 1) + max(d, 0)) / n
        l = (l * (n - 1) + max(-d, 0)) / n
    return 100.0 if l == 0 else 100 - 100 / (1 + g / l)


def ema_series(c, n):
    k, out, e = 2 / (n + 1), [], None
    for x in c:
        e = x if e is None else x * k + e * (1 - k)
        out.append(e)
    return out


def macd(c):
    if len(c) < 35:
        return None
    m = [a - b for a, b in zip(ema_series(c, 12), ema_series(c, 26))]
    s = ema_series(m, 9)
    return {"macd": m[-1], "signal": s[-1], "hist": m[-1] - s[-1], "hist_prev": m[-2] - s[-2]}


def atr_pct(rows, n=14):
    if len(rows) <= n:
        return None
    trs = []
    for i in range(len(rows) - n, len(rows)):
        h, l, pc = rows[i][2], rows[i][3], rows[i - 1][4]
        if h is None or l is None:
            continue
        trs.append(max(h - l, abs(h - pc), abs(l - pc)))
    return sum(trs) / len(trs) / rows[-1][4] * 100 if trs else None


def ret(c, n):
    return (c[-1] / c[-1 - n] - 1) * 100 if len(c) > n and c[-1 - n] else None


def pct_rank(hist, v):
    xs = [x for x in hist if x is not None and x > 0]
    if v is None or len(xs) < 4:
        return None
    return round(sum(1 for x in xs if x < v) * 100 / len(xs))


def median(xs):
    xs = sorted(x for x in xs if x is not None)
    if not xs:
        return None
    m = len(xs) // 2
    return xs[m] if len(xs) % 2 else (xs[m - 1] + xs[m]) / 2


def div_yield(divs, rows):
    """直近1年(最後の日足から365日)の配当の合計÷終値(%)。配当の記録が無ければ None、無配なら 0"""
    if divs is None or not rows:
        return None
    end = datetime.strptime(rows[-1][0], "%Y-%m-%d")
    start = (end - timedelta(days=365)).strftime("%Y-%m-%d")
    tot = sum(a for d, a in divs if d > start)
    return round(tot / rows[-1][4] * 100, 2) if rows[-1][4] else None


def indicators(rows, bench_rows=None):
    c = [r[4] for r in rows]
    v = [r[5] for r in rows]
    last, prev = c[-1], c[-2] if len(c) > 1 else None
    y = c[-252:]
    hi, lo = max(y), min(y)
    s50, s200 = sma(c, 50), sma(c, 200)
    s200_prev = sum(c[-220:-20]) / 200 if len(c) >= 220 else None
    md = macd(c)
    vol20 = None
    if len(c) > 21:
        rs = [math.log(c[i] / c[i - 1]) for i in range(len(c) - 20, len(c)) if c[i - 1]]
        mu = sum(rs) / len(rs)
        vol20 = math.sqrt(sum((x - mu) ** 2 for x in rs) / (len(rs) - 1)) * math.sqrt(252) * 100
    rel3 = None
    if bench_rows:
        bc = [r[4] for r in bench_rows]
        if ret(c, 63) is not None and ret(bc, 63) is not None:
            rel3 = ret(c, 63) - ret(bc, 63)
    return {
        "last": last, "chg1": (last / prev - 1) * 100 if prev else None, "date": rows[-1][0],
        "hi52": hi, "lo52": lo, "pos52": (last - lo) / (hi - lo) * 100 if hi > lo else None, "from_hi": (last / hi - 1) * 100,
        "sma20": sma(c, 20), "sma50": s50, "sma200": s200,
        "d50": (last / s50 - 1) * 100 if s50 else None, "d200": (last / s200 - 1) * 100 if s200 else None,
        "s200_up": (s200 > s200_prev) if s200 and s200_prev else None,
        "rsi": rsi(c), "macd_hist": md and md["hist"], "macd_cross": None if not md else
        ("上抜け" if md["hist"] > 0 >= md["hist_prev"] else "下抜け" if md["hist"] < 0 <= md["hist_prev"] else None),
        "atr": atr_pct(rows), "vol20": vol20,
        "r1m": ret(c, 21), "r3m": ret(c, 63), "r6m": ret(c, 126), "r12m": ret(c, 252), "rel3m": rel3,
        "vratio": v[-1] / (sum(v[-51:-1]) / 50) if len(v) > 51 and sum(v[-51:-1]) else None,
    }


def ni_growth(ni):
    """純利益の伸び(%): 直近12か月 ÷ 約1年前の12か月分。PEG の代わりと、減益の確認に使う"""
    if not ni or not ni[-1][1]:
        return None
    back = [x for x in ni if 270 <= _days(x[0], ni[-1][0]) <= 460]
    return (ni[-1][1] / back[-1][1] - 1) * 100 if back and back[-1][1] > 0 else None


def _assets(ts):
    xs = sorted((ts.get("quarterlyTotalAssets") or []) + (ts.get("annualTotalAssets") or []))
    return xs[-1][1] if xs and xs[-1][1] and xs[-1][1] > 0 else None


def _opa(ts):
    """稼ぐ力: 直近の年の営業利益 ÷ 総資産(%)"""
    oi, ta = _last(sorted(ts.get("annualOperatingIncome") or [])), _assets(ts)
    return oi / ta * 100 if oi is not None and ta else None


def _accr(ts):
    """利益の質(会計発生高): (直近の年の純利益 − 営業キャッシュフロー) ÷ 総資産(%)。小さいほど利益が現金の裏付けを持つ"""
    ni, cf = sorted(ts.get("annualNetIncome") or []), sorted(ts.get("annualOperatingCashFlow") or [])
    ta = _assets(ts)
    if not ni or not cf or not ta or ni[-1][0] != cf[-1][0]:   # 同じ年度どうしで比べる
        return None
    return (ni[-1][1] - cf[-1][1]) / ta * 100


def quality_rank(vals, min_n=20):
    """稼ぐ力・利益の質を、同じ市場の銘柄の中での順位(0〜100、大きいほど良い)にして vals に書き込む。
    vals は [(市場, 業種, valuation の dict)]。金融は総資産の意味が違うので除く"""
    for key, sign in (("opa", 1), ("accr", -1)):
        g = {}
        for mkt, sector, v in vals:
            v[key + "_p"] = None
            if sector not in FIN_SECTORS and v.get(key) is not None:
                g.setdefault(mkt, []).append(v)
        for xs in g.values():
            if len(xs) < min_n:
                continue
            xs.sort(key=lambda v: v[key] * sign)
            for i, v in enumerate(xs):
                v[key + "_p"] = round(100 * i / (len(xs) - 1))


def valuation(ts):
    pe_h = [x[1] for x in ts.get("trailingPeRatio", []) if x[1] is not None]
    ps_h = [x[1] for x in ts.get("trailingPsRatio", [])]
    pe, fpe, mcap = _last(ts.get("trailingPeRatio")), _last(ts.get("trailingForwardPeRatio")), _last(ts.get("trailingMarketCap"))
    eps = [x[1] for x in ts.get("quarterlyDilutedEPS", [])]
    rev = [x[1] for x in ts.get("quarterlyTotalRevenue", [])]
    fcf, ni, arev = _last(ts.get("annualFreeCashFlow")), _last(ts.get("annualNetIncome")), _last(ts.get("annualTotalRevenue"))
    yoy = lambda xs: (xs[-1] / xs[-5] - 1) * 100 if len(xs) >= 5 and xs[-5] and xs[-5] > 0 else None   # noqa: E731
    return {
        "pe": pe if pe and pe > 0 else None, "fpe": fpe if fpe and fpe > 0 else None,
        "peg": _last(ts.get("trailingPegRatio")), "pb": _last(ts.get("trailingPbRatio")), "ps": _last(ts.get("trailingPsRatio")),
        "ev_ebitda": _last(ts.get("trailingEnterprisesValueEBITDARatio")), "ev_rev": _last(ts.get("trailingEnterprisesValueRevenueRatio")),
        "mcap": mcap, "pe_pct": pct_rank(pe_h, pe), "pe_med": median([x for x in pe_h if x and x > 0]), "pe_n": len([x for x in pe_h if x and x > 0]),
        "ps_pct": pct_rank(ps_h, _last(ts.get("trailingPsRatio"))), "ps_med": median(ps_h),
        "eps_yoy": yoy(eps), "rev_yoy": yoy(rev), "eps_ttm": sum(eps[-4:]) if len(eps) >= 4 else None,
        "fcf_yield": fcf / mcap * 100 if fcf is not None and mcap else None,
        "margin": ni / arev * 100 if ni is not None and arev else None,
        "loss": bool(ni is not None and ni < 0) or bool(ts.get("_loss")),
        "ni_growth": ni_growth(ts.get("_ni") or []),
        "pb_pct": pct_rank([x[1] for x in ts.get("trailingPbRatio", [])], _last(ts.get("trailingPbRatio"))),
        "ev_pct": pct_rank([x[1] for x in ts.get("trailingEnterprisesValueEBITDARatio", [])], _last(ts.get("trailingEnterprisesValueEBITDARatio")))
        if len(ts.get("trailingEnterprisesValueEBITDARatio") or []) >= 6 else None,
        "opa": _opa(ts), "accr": _accr(ts),
        "ps_ev": bool(ts.get("_ps_ev")), "derived": bool(ts.get("_derived")), "adr": bool(ts.get("_adr")),
        "pe_hist": [x for x in ts.get("trailingPeRatio", []) if x[1] is not None][-24:],
    }


def _band(x, cuts, scores):
    """cuts を下から順に見て、x がどの区間かで点数を返す"""
    if x is None:
        return None
    for c, s in zip(cuts, scores):
        if x < c:
            return s
    return scores[-1]


def f1(x, d=1):
    return "—" if x is None else f"{x:.{d}f}"


def judge(v, ind, sec, sector, short=None, div=None):
    """割安・割高の判断。要因ごとに 割安側+2〜割高側−2 の点数と理由。重み付き平均で5段階"""
    parts = []

    def add(key, name, score, w, text):
        if score is not None:
            parts.append({"key": key, "name": name, "score": score, "w": w, "text": text})
    fin = sector in FIN_SECTORS
    # 1. 自分の過去のPER
    if v["pe"] and v["pe_pct"] is not None:
        s = _band(v["pe_pct"], [20, 40, 61, 81], [2, 1, 0, -1, -2])
        add("pe_hist", "自分の過去のPER", s, 3 if v["pe_n"] >= 8 else 1.5,
            f"実績PERは{f1(v['pe'])}倍。過去{'2年の月末' if v.get('derived') else ''}{v['pe_n']}回の記録の中で" + ("最も低い水準" if v['pe_pct'] == 0 else "最も高い水準" if v['pe_pct'] >= 100 else f"下から{v['pe_pct']}%の位置") + f"(中央値 {f1(v['pe_med'])}倍)。"
            + ("自分の過去より安い水準です。" if s > 0 else "自分の過去より高い水準です。" if s < 0 else "過去の平均的な水準です。"))
    # 2. 業種のPER
    if v["pe"] and sec.get("pe"):
        r = v["pe"] / sec["pe"]
        s = _band(r, [0.7, 0.9, 1.11, 1.4], [2, 1, 0, -1, -2])
        # 検証(2026-11-29): 3か月後の差ほぼ0 → 重みを下げた。2026-12-08 の検証(2024〜2026年)では米日・各年とも割安側が上回った → 1.5
        add("pe_sector", "業種と比べたPER", s, 1.5, f"業種({sector})の中央値 {f1(sec['pe'])}倍に対し {f1(v['pe'])}倍({f1(r * 100, 0)}%)。"
            + ("業種の中で割安です。" if s > 0 else "業種の中で割高です。" if s < 0 else "業種並みです。"))
    # 3. 成長を割り引いた見方(PEG、予想PERと実績PERの差、EPSの伸び)
    if v["peg"] and 0 < v["peg"] <= 10:   # 10を超えるPEGは成長率の分母が小さすぎて意味を持たない(データの歪み)
        s = _band(v["peg"], [1, 1.5, 2, 3], [2, 1, 0, -1, -2])
        add("peg", "成長を割り引いた割安さ(PEG)", s, 2, f"PEG(PER÷利益の成長率)は{f1(v['peg'], 2)}。1未満は成長に比べて割安、2を超えると成長を織り込み過ぎと読まれます。")
    if v["pe"] and v["fpe"]:
        g = (v["pe"] / v["fpe"] - 1) * 100
        s = _band(g, [-10, 0, 15, 40], [-1, 0, 0, 1, 2])
        # 検証(2026-11-29): 3か月後に逆向き(−2.6%)だったため、点数に入れず参考にする
        parts.append({"key": "fwd", "name": "利益の伸びの見込み(参考・点数に入れない)", "score": None, "w": 0, "text": f"予想PER {f1(v['fpe'])}倍は実績PER {f1(v['pe'])}倍より" + (f"低く、来期の利益が約{f1(g, 0)}%伸びる見込みです。" if g > 0 else f"高く、来期の利益は減る見込みです(約{f1(-g, 0)}%)。")
                      + "過去の検証では、この差で先の株価を当てる力は見られませんでした。"})
    # 4. 業種と比べたEV/EBITDA(金融は使わない)・PBR(金融は重く)
    if not fin and v["ev_ebitda"] and v["ev_ebitda"] > 0 and sec.get("ev_ebitda"):
        r = v["ev_ebitda"] / sec["ev_ebitda"]
        s = _band(r, [0.7, 0.9, 1.11, 1.4], [2, 1, 0, -1, -2])
        # 検証: 3か月後の差 +0.6% と弱い
        add("ev", "業種と比べたEV/EBITDA", s, 1.0, f"EV/EBITDA {f1(v['ev_ebitda'])}倍(業種の中央値 {f1(sec['ev_ebitda'])}倍)。借金も含めた会社全体の値段を、稼ぐ力で割った倍率です。")
    if v["pb"] and v["pb"] > 0 and sec.get("pb"):
        r = v["pb"] / sec["pb"]
        s = _band(r, [0.7, 0.9, 1.11, 1.4], [2, 1, 0, -1, -2])
        # 検証: 3か月後の差 +1.9% → 金融以外も重く
        add("pb", "業種と比べたPBR", s, 2.5 if fin else 1.5, f"PBR {f1(v['pb'], 2)}倍(業種の中央値 {f1(sec['pb'], 2)}倍)。" + ("金融は資産の価値で比べるのが基本です。" if fin else ""))
    # 5. 現金を生む力
    if not fin and v["fcf_yield"] is not None:
        s = _band(v["fcf_yield"], [1, 2, 4, 6], [-2, -1, 0, 1, 2])
        add("fcf", "フリーキャッシュフロー利回り", s, 1.5, f"FCF利回りは{f1(v['fcf_yield'])}%(時価総額に対して1年に生む現金)。4%以上は現金の面で割安、1%未満は将来の成長への期待が大きく乗った値段です。")
    # 6. 自分の過去のPSR(赤字の会社はこちらを重く)
    if v["ps_pct"] is not None:
        s = _band(v["ps_pct"], [20, 40, 61, 81], [2, 1, 0, -1, -2])
        # 検証: 3か月後の差 +2.2% → 重く
        add("ps_hist", "自分の過去のEV/売上" if v.get("ps_ev") else "自分の過去のPSR", s, 2,
            (f"EV/売上(借金も含めた会社の値段÷売上){f1(v['ps'], 1)}倍は、過去の記録の中で" if v.get("ps_ev") else f"PSR(時価総額÷売上){f1(v['ps'], 1)}倍は、過去の記録の中で")
            + ("最も低い水準です。" if v['ps_pct'] == 0 else "最も高い水準です。" if v['ps_pct'] >= 100 else f"下から{v['ps_pct']}%の位置です。"))
    # 7〜9(2026-12-08 Shio「複合的に判定して精度を高める」): 自分の過去のPBR・EV/EBITDA、利益の伸びを割り引いたPER
    pos = lambda p: "最も低い水準" if p == 0 else "最も高い水準" if p >= 100 else f"下から{p}%の位置"   # noqa: E731
    if v.get("pb_pct") is not None and v["pb"]:
        s = _band(v["pb_pct"], [20, 40, 61, 81], [2, 1, 0, -1, -2])
        # 検証(2026-12-08): 3か月後の差 +10%と大きいが、自己資本の記録が2026年分しか無く1つの時期だけなので、重みは控えめにする
        add("pb_hist", "自分の過去のPBR", s, 1.0, f"PBR {f1(v['pb'], 2)}倍は、自分の過去2年の中で{pos(v['pb_pct'])}です。")
    if not fin and v.get("ev_pct") is not None:
        s = _band(v["ev_pct"], [20, 40, 61, 81], [2, 1, 0, -1, -2])
        # 検証(2026-12-08): 割安側が3か月後に約2%下回った(逆向き)ため、点数に入れず参考にする
        parts.append({"key": "ev_hist", "name": "自分の過去のEV/EBITDA(参考・点数に入れない)", "score": None, "w": 0,
                      "text": f"EV/EBITDA {f1(v['ev_ebitda'])}倍は、自分の過去の記録の中で{pos(v['ev_pct'])}です。過去の検証では、この比べ方で先の株価を当てる力は見られませんでした。"})
    g = v.get("ni_growth")
    if not v["peg"] and v["pe"] and g is not None:
        if 0 < g <= 100:
            pg = v["pe"] / g
            s = _band(pg, [1, 1.5, 2, 3], [2, 1, 0, -1, -2])
            add("growth", "利益の伸びを割り引いたPER", s, 1.0, f"純利益は1年で{g:+.0f}%。PER {f1(v['pe'])}倍をこの伸びで割ると{f1(pg, 2)}(1未満は伸びに比べて割安、2を超えると割高と読まれます)。")
        elif g < -15:
            add("growth", "利益の伸びを割り引いたPER", -1, 1.0, f"純利益は1年で{g:+.0f}%と減っています。利益が減っている時のPERの低さは、割り引いて見る必要があります。")
        elif g > 100:
            parts.append({"key": "growth", "name": "利益の伸び(参考・点数に入れない)", "score": None, "w": 0,
                          "text": f"純利益は1年で{g:+.0f}%。一時的な要因を含む可能性が大きいため、点数には入れません。"})
    # 10〜11(2026-12-10): 稼ぐ力と利益の質。同じ市場の銘柄の中での順位。2023〜2026年の検証で、足すと60営業日後を当てる力
    # (順位相関)が 0.078 → 0.090 に上がり、米国・日本・直近の期間のどれでも上がった。安いのに利益の質が悪い銘柄は伸びにくい
    if v.get("opa_p") is not None:
        s = _band(v["opa_p"], [20, 40, 60, 80], [-2, -1, 0, 1, 2])
        add("opa", "稼ぐ力(営業利益÷総資産)", s, 1.0, f"総資産に対する営業利益は{f1(v['opa'])}%で、同じ市場の銘柄の中で上から{100 - v['opa_p']}%の位置です。"
            + ("資産をよく利益に変えている会社は、同じ値段なら割安と読みます。" if s > 0 else "資産に比べて稼ぐ力が弱く、安さが続く理由になり得ます。" if s < 0 else "平均的な稼ぐ力です。"))
    if v.get("accr_p") is not None:
        s = _band(v["accr_p"], [20, 40, 60, 80], [-2, -1, 0, 1, 2])
        add("accr", "利益の質(利益と現金の差)", s, 1.0, f"純利益と営業キャッシュフローの差は総資産の{f1(v['accr'])}%"
            + ("(現金が利益を上回る)" if v["accr"] < 0 else "(利益が現金を上回る)") + f"で、同じ市場の銘柄の中で質の良い方から{100 - v['accr_p']}%の位置です。"
            + ("利益が現金で裏付けられています。" if s > 0 else "利益に現金の裏付けが薄く、先で利益が減りやすい形です。" if s < 0 else "平均的な質です。"))
    sp = [p for p in parts if p.get("score") is not None and p.get("w")]   # 参考(点数に入れない)の項目は除く
    tw = sum(p["w"] for p in sp)
    score = sum(p["score"] * p["w"] for p in sp) / tw if tw else None
    # 2026-12-08: 1要因だけ(重みの合計が3未満)では判断しない。データが欠けた日に EV/EBITDA だけで両端の判断が並んだため
    if tw < 3:
        score = None
    label = None if score is None else "割安" if score >= 1.0 else "やや割安" if score >= 0.35 else "妥当" if score > -0.35 else "やや割高" if score > -1.0 else "割高"
    # 確信度は「中」まで(2026-11-29 検証: 割安・割高の判断で3か月後の指数との差を当てる力は弱い。1か月では見られない)
    conf = "中" if tw >= 5 else "低"
    # 値位置(テクニカル): 割安かどうかとは別の軸
    t = 0
    tn = []
    if ind.get("d200") is not None:
        t += 1 if ind["d200"] > 0 else -1
        tn.append(f"200日線の{'上' if ind['d200'] > 0 else '下'}({ind['d200']:+.1f}%)")
    if ind.get("s200_up") is not None:
        t += 1 if ind["s200_up"] else -1
        tn.append(f"200日線は{'上向き' if ind['s200_up'] else '下向き'}")
    if ind.get("rsi") is not None:
        tn.append(f"RSI {ind['rsi']:.0f}")
    trend = "上昇トレンド" if t >= 2 else "下落トレンド" if t <= -2 else "方向感なし"
    stretch = None
    if ind.get("rsi") is not None:
        stretch = "売られ過ぎ" if ind["rsi"] < 30 else "買われ過ぎ" if ind["rsi"] > 70 else None
    tech = {"trend": trend, "stretch": stretch, "notes": tn}
    # 総合の読み方
    if label is None:
        summary = "業績のデータが足りないため、割安・割高を判断できません。値位置だけを参考にしてください。"
    else:
        cheap, rich = score >= 0.35, score <= -0.35
        if cheap and trend == "下落トレンド":
            summary = f"業績から見ると{label}ですが、株価は下落トレンドの中にあります。安いのには理由がある(業績の悪化の織り込み)こともあり、割安のまま下がり続ける「バリュートラップ」に注意が要ります。200日線を取り戻すなど、下げ止まりを確かめてからが定石です。"
        elif cheap:
            summary = f"業績から見ると{label}で、株価も{trend if trend != '方向感なし' else '下げ止まりつつある'}状態です。割安さと値動きが同じ向きを指しています。"
        elif rich and trend == "上昇トレンド":
            summary = f"業績から見ると{label}ですが、上昇トレンドが強く、成長への期待が割高さを支えています。期待が崩れた時の下げは大きくなりやすいため、損切りの位置を決めて臨む局面です。"
        elif rich:
            summary = f"業績から見ると{label}で、株価の勢いも{'弱まっています' if trend == '下落トレンド' else '強くありません'}。割高さが修正される(株価が下がる・利益が追いつく)のを待つ局面です。"
        else:
            summary = f"業績から見ると妥当な水準で、株価は{trend}です。割安さ・割高さよりも、業績の伸びとトレンドの続き方が鍵になります。"
        if stretch:
            summary += f" 短期ではRSIが{ind['rsi']:.0f}と{stretch}の水準です。"
    # プロの見方
    lv = []
    if ind.get("sma50"):
        lv.append(f"50日線 {ind['sma50']:,.2f}")
    if ind.get("sma200"):
        lv.append(f"200日線 {ind['sma200']:,.2f}")
    lv.append(f"52週安値 {ind['lo52']:,.2f}・高値 {ind['hi52']:,.2f}")
    trader = (f"{trend}。" + ("押し目は50日線・200日線での下げ止まりを確かめて小さく入り、終値で200日線を割ったら撤退が基本です。" if trend == "上昇トレンド" else
                              "戻りは200日線が上値の壁になりやすく、逆張りの買いは下げ止まり(安値を更新しなくなる・出来高を伴う陽線)を待ちます。" if trend == "下落トレンド" else
                              "方向が出るまでは様子見か小さく。52週の高値・安値のどちらを先に抜けるかで流れを判断します。")
              + (f" 1日の平均の値幅は約{ind['atr']:.1f}%で、損切りはその2倍(約{ind['atr'] * 2:.1f}%)が目安です。" if ind.get("atr") else "")
              + " 目安の価格: " + "、".join(lv) + "。")
    investor = ("数か月〜数年で見ると、" + ("割安さが業績の悪化で正当化されていないか(EPS・売上の伸び)を確かめた上で、分けて買う候補になります。" if label in ("割安", "やや割安") else
                                      "成長が期待どおり続けば割高さは利益の伸びで解消しますが、期待の高い分だけ、決算の小さな失望でも大きく下がります。持ち高は控えめにします。" if label in ("割高", "やや割高") else
                                      "値段は業績に見合っており、今後の利益の伸びがリターンを決めます。"))
    changes = []
    if v["pe"] and v["pe_med"]:
        changes.append(f"株価が過去の中央値のPER({f1(v['pe_med'])}倍)に相当する水準まで動けば、自分の過去との比較は中立になります")
    if v["eps_yoy"] is not None:
        changes.append(f"EPSの伸び(前年比 {v['eps_yoy']:+.0f}%)が鈍ると、成長を割り引いた割安さは失われます")
    if ind.get("sma200"):
        changes.append(f"終値が200日線({ind['sma200']:,.2f})を{'割り込む' if (ind.get('d200') or 0) > 0 else '取り戻す'}と、トレンドの判断が変わります")
    if div is not None and div > 0:
        parts.append({"key": "div", "name": "配当利回り(参考・点数に入れない)", "score": None, "w": 0,
                      "text": f"直近1年の配当は株価の{div:.2f}%。" + ("4%を超える高配当は、株価が下がって利回りが上がっている(減配の心配)こともあるので、利益と配当の続き方を確かめます。" if div >= 4 else
                                                         "配当が値段を下支えする水準です。" if div >= 2.5 else "配当よりも成長(利益の伸び)で評価される銘柄です。")})
    if short is not None:
        parts.append({"key": "short", "name": "空売りの比率(参考・点数に入れない)", "score": None, "w": 0,
                      "text": f"直近数日の出来高のうち空売りは{short}%。" + ("50%を超えると下げを見込む売りが多い状態で、好材料が出ると買い戻しで急に上がることもあります。" if short > 50 else "目立った偏りはありません。")})
    return {"label": label, "score": None if score is None else round(score, 2), "conf": conf, "tech": tech, "summary": summary,
            "parts": parts, "trader": trader, "investor": investor, "changes": changes}


# ---------- ETF ----------
def basket_valuation(members):
    """中身に近い銘柄の集まりから、ETFのPER等を推計する。PERは時価総額の加重(調和平均)、過去との比較は各銘柄の百分位の時価総額加重"""
    ms = [(sym, g) for sym, g in members if g[6].get("mcap")]
    if len(ms) < 3:
        return None
    tot = sum(g[6]["mcap"] for _, g in ms)

    def harmonic(key):
        xs = [(g[6]["mcap"], g[6][key]) for _, g in ms if g[6].get(key) and g[6][key] > 0]
        cap = sum(m for m, _ in xs)
        return cap / sum(m / v for m, v in xs) if xs and cap / tot >= 0.5 else None
    pp = [(g[6]["mcap"], g[6]["pe_pct"]) for _, g in ms if g[6].get("pe_pct") is not None]
    top = sorted(ms, key=lambda x: -x[1][6]["mcap"])[:8]
    return {"pe": harmonic("pe"), "fpe": harmonic("fpe"), "pb": harmonic("pb"), "ps": harmonic("ps"), "ev_ebitda": harmonic("ev_ebitda"),
            "peg": median([g[6]["peg"] for _, g in ms if g[6].get("peg") and 0 < g[6]["peg"] <= 10]),
            "pe_pct": round(sum(m * p for m, p in pp) / sum(m for m, _ in pp)) if pp else None, "pe_n": len(pp),
            "eps_yoy": median([g[6]["eps_yoy"] for _, g in ms if g[6].get("eps_yoy") is not None]),
            "n": len(ms), "members": [[sym, g[0], round(g[6]["mcap"] * 100 / tot, 1), g[6].get("pe") and round(g[6]["pe"], 1), g[6].get("pe_pct")] for sym, g in top]}


def judge_etf(bv, mkt_pe, ind, lev, desc, under_ind=None):
    parts = []

    def add(key, name, score, w, text):
        if score is not None:
            parts.append({"key": key, "name": name, "score": score, "w": w, "text": text})
    if bv:
        if bv["pe_pct"] is not None:
            s = _band(bv["pe_pct"], [20, 40, 61, 81], [2, 1, 0, -1, -2])
            add("pe_hist", "中身の銘柄の、自分の過去との比較", s, 3, f"中身に近い{bv['n']}銘柄の実績PERは、それぞれの過去の記録の中で平均すると下から{bv['pe_pct']}%の位置(時価総額で加重)。"
                + ("中身が自分の過去より安い水準です。" if s > 0 else "中身が自分の過去より高い水準です。" if s < 0 else "中身は過去の平均的な水準です。"))
        if bv["pe"] and bv["fpe"]:
            g = (bv["pe"] / bv["fpe"] - 1) * 100
            s = _band(g, [-10, 0, 15, 40], [-1, 0, 0, 1, 2])
            add("fwd", "中身の利益の伸びの見込み", s, 1.5, f"推計の予想PER {f1(bv['fpe'])}倍は実績PER {f1(bv['pe'])}倍より" + (f"低く、利益が約{f1(g, 0)}%伸びる見込みです。" if g > 0 else f"高く、利益は減る見込みです。"))
        if bv["peg"]:
            s = _band(bv["peg"], [1, 1.5, 2, 3], [2, 1, 0, -1, -2])
            add("peg", "成長を割り引いた割安さ(PEGの中央値)", s, 2, f"中身の銘柄のPEGの中央値は{f1(bv['peg'], 2)}。1未満は成長に比べて割安、2を超えると成長を織り込み過ぎと読まれます。")
        if bv["pe"] and mkt_pe:
            r = bv["pe"] / mkt_pe
            s = _band(r, [0.8, 0.95, 1.15, 1.5], [1, 0, 0, -1, -1])   # 業種は構造的に倍率が違うので、点数の幅を小さく・重みを軽く
            add("vs_mkt", "市場全体と比べたPER", s, 0.8, f"推計の実績PER {f1(bv['pe'])}倍は、市場全体(この一覧の同じ市場の銘柄)の{f1(mkt_pe)}倍の{f1(r * 100, 0)}%です。成長の速い業種はもともと高めです。")
    sp = [p for p in parts if p.get("score") is not None and p.get("w")]   # 参考(点数に入れない)の項目は除く
    tw = sum(p["w"] for p in sp)
    score = sum(p["score"] * p["w"] for p in sp) / tw if tw else None
    label = None if score is None else "割安" if score >= 1.0 else "やや割安" if score >= 0.35 else "妥当" if score > -0.35 else "やや割高" if score > -1.0 else "割高"
    # 値位置は個別株と同じ見方
    base = judge({"pe": None, "pe_pct": None, "pe_n": 0, "peg": None, "fpe": None, "ev_ebitda": None, "pb": None, "fcf_yield": None, "ps_pct": None,
                  "pe_med": None, "eps_yoy": bv and bv.get("eps_yoy")}, ind, {}, "")
    tech = base["tech"]
    if lev != 1 and under_ind:
        tech = judge({"pe": None, "pe_pct": None, "pe_n": 0, "peg": None, "fpe": None, "ev_ebitda": None, "pb": None, "fcf_yield": None, "ps_pct": None,
                      "pe_med": None, "eps_yoy": None}, under_ind, {}, "")["tech"]
        tech = dict(tech, notes=["元の指数の値位置"] + tech["notes"])
    if label is None:
        summary = f"{desc}は利益で値段を測れない(または中身の推計に使える銘柄が少ない)ため、割安・割高は判断しません。値位置({tech['trend']})を参考にしてください。"
    else:
        summary = f"中身({desc})を業績から見ると{label}(中身に近い銘柄からの推計)。{'元の指数' if lev != 1 else '株価'}は{tech['trend']}です。"
        if label in ("割安", "やや割安") and tech["trend"] == "下落トレンド":
            summary += "割安でも下落が続いている時は、下げ止まりを確かめてからが定石です。"
        elif label in ("割高", "やや割高") and tech["trend"] == "上昇トレンド":
            summary += "割高でも勢いが支えている状態で、期待が崩れた時の下げは大きくなりやすいです。"
    lv = None
    if lev != 1:
        sig = (under_ind or ind).get("vol20")
        vol = (under_ind or {}).get("vol1y") or sig
        # 毎日の倍率の調整による目減り: 指数が横ばいでも1年で約 1−exp(−k·σ²) 減る(k=L(L−1)/2、インバースは k=|L|(|L|+1)/2)
        k = abs(lev) * (abs(lev) - 1 if lev > 0 else abs(lev) + 1) / 2
        drag = (1 - math.exp(-k * (vol / 100) ** 2)) * 100 if vol and vol < 200 else None
        real = ind.get("r12m")
        und = (under_ind or {}).get("r12m")
        lv = {"lev": lev, "vol": vol and round(vol, 1), "drag": drag and round(drag, 1), "r12m": real and round(real, 1), "under_r12m": und and round(und, 1),
              "ideal": und is not None and round(lev * und, 1) or None}
        inv = lev < 0
        summary += (f" この判断は元の指数についてのものです。{'インバース(逆)型は、指数が下がると上がります。指数が割高な時に下げに備える道具ですが、' if inv else ''}"
                    f"{abs(lev)}倍型は毎日の値動きの{abs(lev)}倍を目指すため、上げ下げを繰り返すと目減りします"
                    + (f"(今の元の指数の変動率 年{vol:.0f}%では、指数が1年横ばいでも約{drag:.0f}%目減りする計算)" if drag else "") + "。数日〜数週の短期の売買向けで、長く持つものではありません。")
        if real is not None and und is not None:
            summary += f" 実際、直近1年の騰落は{real:+.1f}%で、元の指数({und:+.1f}%)の{lev}倍({lev * und:+.1f}%)とずれています。"
    trader = (f"{tech['trend']}。" + ("レバレッジ型は損失も速いため、損切りの幅を先に決め、1回の金額を小さくするのが鉄則です。" if lev != 1 else
                                     "指数のETFは個別株より値動きが穏やかで、トレンドに沿って200日線を目安に持つ・外すを決める使い方が基本です。")
              + (f" 1日の平均の値幅は約{ind['atr']:.1f}%で、損切りはその2倍(約{ind['atr'] * 2:.1f}%)が目安です。" if ind.get("atr") else ""))
    if lev == 1 and ind.get("div_yield"):
        parts.append({"key": "div", "name": "分配金の利回り(参考・点数に入れない)", "score": None, "w": 0,
                      "text": f"直近1年の分配金は価格の{ind['div_yield']:.2f}%です。"})
    investor = ("長く持つ道具ではありません(目減りするため)。" if lev != 1 else
                "数か月〜数年で見ると、" + ("中身が割安な時期に分けて買うと、平均の取得価格を下げられます。" if label in ("割安", "やや割安") else
                                          "中身が割高な時期は、一度に買わず積み立てで時間を分けるのが無難です。" if label in ("割高", "やや割高") else
                                          "決めた比率で積み立てを続け、配分を定期的に戻すのが基本です。"))
    changes = []
    if ind.get("sma200"):
        changes.append(f"終値が200日線({ind['sma200']:,.2f})を{'割り込む' if (ind.get('d200') or 0) > 0 else '取り戻す'}と、トレンドの判断が変わります")
    if bv and bv.get("members"):
        changes.append("中身の上位(" + "・".join(m[0] for m in bv["members"][:3]) + ")の決算と株価が、この判断を大きく動かします")
    conf = "中" if tw >= 5 else "低"
    return {"label": label, "score": None if score is None else round(score, 2), "conf": conf, "tech": tech, "summary": summary,
            "parts": parts, "trader": trader, "investor": investor, "changes": changes, "lev": lv}


def build_etfs(got, chart=fetch_chart, sleep=0.3, now=None, etfs=None):
    now = now or datetime.now(JST)
    etfs = ETFS if etfs is None else etfs
    raw = {}
    for e in etfs:
        try:
            meta, rows = chart(e[0], "2y")
            if len(rows) < 60:
                raise ValueError("日足が少ない")
            ind = indicators(rows)
            ind["div_yield"] = div_yield(meta.get("divs"), rows)
            c = [r[4] for r in rows][-253:]
            if len(c) > 30:
                rs = [math.log(c[i] / c[i - 1]) for i in range(1, len(c)) if c[i - 1]]
                rs = [x for x in rs if abs(x) < 0.25]   # 分割・併合や誤ったデータの日を除く(1321.T は日足に飛びがある)
                mu = sum(rs) / len(rs)
                ind["vol1y"] = math.sqrt(sum((x - mu) ** 2 for x in rs) / (len(rs) - 1)) * math.sqrt(252) * 100
            raw[e[0]] = (e, meta, rows, ind)
        except Exception as ex:
            print(f"  [WARN] ETF {e[0]} を取れない: {type(ex).__name__}: {ex}")
        if sleep:
            time.sleep(sleep)
    docs, index = {}, []
    mkt_pe = {}
    for m in ("us", "jp"):
        bv = basket_valuation([(s, g) for s, g in got.items() if g[2] == m])
        mkt_pe[m] = bv and bv["pe"]
    for sym, (e, meta, rows, ind) in raw.items():
        _, ja, desc, basket, lev, under = e
        mkt = "jp" if sym.endswith(".T") else "us"
        bv = basket_valuation([(s, g) for s, g in got.items() if BASKET[basket](g)]) if basket else None
        ui = raw[under][3] if under and under in raw else None
        jd = judge_etf(bv, mkt_pe.get("jp" if basket == "jp" else "us"), ind, lev, desc, ui)
        val = {"pe": bv and bv["pe"], "fpe": bv and bv["fpe"], "peg": bv and bv["peg"], "pb": bv and bv["pb"], "ps": bv and bv["ps"],
               "ev_ebitda": bv and bv["ev_ebitda"], "pe_pct": bv and bv["pe_pct"], "eps_yoy": bv and bv["eps_yoy"], "basket": True}
        doc = {"sym": sym, "name": ja, "en": meta.get("longName") or meta.get("shortName") or sym, "sector": "ETF", "mkt": mkt, "etf": True,
               "desc": desc, "lev": lev, "under": under, "members": bv and bv["members"], "basket_n": bv and bv["n"],
               "cur": meta.get("currency"), "exch": meta.get("fullExchangeName") or meta.get("exchangeName"), "updated": now.strftime("%Y-%m-%dT%H:%M+09:00"),
               "px": [[r[0], _r(r[1]), _r(r[2]), _r(r[3]), _r(r[4]), r[5]] for r in rows[-260:]],
               "ind": {k: (_r(v) if isinstance(v, float) else v) for k, v in ind.items()},
               "val": {k: (_r(v, 3) if isinstance(v, float) else v) for k, v in val.items()}, "sec": {}, "short_ratio": None, "judge": jd}
        docs[sym] = doc
        index.append({"sym": sym, "name": ja, "en": doc["en"], "sector": "ETF", "mkt": mkt, "label": jd["label"], "score": jd["score"],
                      "last": doc["ind"]["last"], "chg1": doc["ind"]["chg1"], "etf": True, "lev": lev})
    return docs, index


def _r(x, d=2):
    return None if x is None else round(x, d)


# ---------- オプションと決算の反応(2026-12-02、options.py) ----------
# 業種ごとに、決算の波及を見る関連ETF(米国はセクターETF、日本はTOPIX-17業種のETF)
PEER_ETF = {
    ("us", "半導体"): "SMH", ("us", "ソフトウェア"): "XLK", ("us", "ハードウェア"): "XLK", ("us", "通信・メディア"): "XLC",
    ("us", "一般消費財"): "XLY", ("us", "生活必需品"): "XLP", ("us", "ヘルスケア"): "XLV", ("us", "金融"): "XLF",
    ("us", "資本財"): "XLI", ("us", "エネルギー"): "XLE", ("us", "素材"): "XLB", ("us", "公益"): "XLU", ("us", "不動産"): "XLRE",
    ("jp", "自動車"): "1622.T", ("jp", "電機・精密"): "1625.T", ("jp", "半導体"): "1625.T", ("jp", "化学"): "1620.T",
    ("jp", "情報通信"): "1626.T", ("jp", "娯楽"): "1626.T", ("jp", "銀行・金融"): "1631.T", ("jp", "商社"): "1629.T",
    ("jp", "機械"): "1624.T", ("jp", "小売・サービス"): "1630.T", ("jp", "医薬品"): "1621.T", ("jp", "食品"): "1617.T",
    ("jp", "運輸"): "1628.T", ("jp", "素材・エネルギー"): "1618.T", ("jp", "非鉄・電線"): "1623.T", ("jp", "不動産"): "1633.T", ("jp", "建設"): "1619.T",
}
# 関連ETFの日本語の名前(画面と文に記号のまま出さない)
PEER_NAME = {"SMH": "半導体ETF(SMH)", "XLK": "テクノロジー株ETF(XLK)", "XLC": "通信サービス株ETF(XLC)", "XLY": "一般消費財株ETF(XLY)",
             "XLP": "生活必需品株ETF(XLP)", "XLV": "ヘルスケア株ETF(XLV)", "XLF": "金融株ETF(XLF)", "XLI": "資本財株ETF(XLI)",
             "XLE": "エネルギー株ETF(XLE)", "XLB": "素材株ETF(XLB)", "XLU": "公益株ETF(XLU)", "XLRE": "不動産株ETF(XLRE)",
             "1617.T": "TOPIX食品ETF", "1619.T": "TOPIX建設・資材ETF", "1618.T": "TOPIXエネルギー資源ETF", "1620.T": "TOPIX素材・化学ETF", "1621.T": "TOPIX医薬品ETF",
             "1622.T": "TOPIX自動車・輸送機ETF", "1623.T": "TOPIX鉄鋼・非鉄ETF", "1624.T": "TOPIX機械ETF", "1625.T": "TOPIX電機・精密ETF",
             "1626.T": "TOPIX情報通信・サービスETF", "1628.T": "TOPIX運輸・物流ETF", "1629.T": "TOPIX商社・卸売ETF", "1630.T": "TOPIX小売ETF",
             "1631.T": "TOPIX銀行ETF", "1633.T": "TOPIX不動産ETF"}
OPT_BUDGET = 900   # オプションの取得に使う時間の上限(秒)。ワークフローの上限(40分)の中に収める
OPT_MARKET = ["SPY", "QQQ", "IWM", "SMH", "SOXX", "XLK", "XLF", "XLE", "TLT", "GLD"]   # 市場全体として見るETF(index.jsonにも載せる)


VOL_INDEX = {"SPY": ("^VIX", "VIX"), "QQQ": ("^VXN", "VXN"), "GLD": ("^GVZ", "金のVIX")}   # CBOEの変動率指数(IWMのRVXはYahooで取れない)


def vol_index(chart=fetch_chart):
    """ETF → (市場が織り込む年率の変動率, 指数の名前)。OCCの建玉には値段が無いため、予想変動幅はこれで出す"""
    out = {}
    for etf, (ix, name) in VOL_INDEX.items():
        try:
            v = chart(ix, "1mo")[1][-1][4]
            if v and v > 0:
                out[etf] = (v / 100, name)
        except Exception as e:
            print(f"  [WARN] {ix} を取れない: {type(e).__name__}")
    return out


def add_options(stocks, got, qd, bench, chart=fetch_chart, now=None, opt_get=None, sleep=0.25, occ_get=None):
    """各銘柄の文書に opt(オプションの要約)と earnhist(過去の決算の反応と関連ETFの動き)を足す。
    オプションは米国の銘柄とETFだけ(日本の個別株オプションは無料で取れない)。窓口が使えない日は最初の数件で諦める"""
    import options as O
    now = now or datetime.now(JST)
    today = now.date()
    peers = {}
    for sym in sorted(set(PEER_ETF.values())):
        try:
            peers[sym] = [(r[0], r[4]) for r in chart(sym, "2y")[1]]
        except Exception as e:
            print(f"  [WARN] 関連ETF {sym} を取れない: {type(e).__name__}")
    names = {"SPY": "S&P 500(SPY)", "1306.T": "TOPIX(ETF)"}
    nh = 0
    for sym, g in got.items():
        ja, sector, mkt, meta, rows = g[:5]
        pe = PEER_ETF.get((mkt, sector))
        pr = {}
        if pe and pe in peers:
            pr[PEER_NAME.get(pe, pe)] = peers[pe]
        b = BENCH.get(mkt)
        if b and bench.get(mkt):
            pr[names.get(b, b)] = [(r[0], r[4]) for r in bench[mkt]]
        eh = O.earn_reactions(rows, qd.get(sym) or [], pr, next_earn=((stocks.get(sym) or {}).get("earn") or [None])[0])
        if eh and sym in stocks:
            eh["peer"] = PEER_NAME.get(pe, pe)
            stocks[sym]["earnhist"] = eh
            nh += 1
    ok = fail = 0
    t0 = time.time()
    order = [s for s in OPT_MARKET if s in stocks] + [s for s, d in stocks.items() if d.get("mkt") == "us" and s not in OPT_MARKET]
    src, vix, i = "Nasdaq", None, 0
    while i < len(order):   # 市場全体のETFを先に(時間切れでも主要な分は残す)
        if src == "Nasdaq" and fail >= 3 and ok == 0:
            # 2026-12-17〜: Nasdaqが時間切れで返事をしない。OCCの建玉(値段なし)に切り替え、失敗した分(SPYなど)から取り直す
            print("  [WARN] Nasdaqのオプションの窓口が使えないため、OCCの建玉に切り替える")
            src, fail, vix, i = "OCC", 0, vol_index(chart), 0
        sym = order[i]
        i += 1
        doc = stocks[sym]
        if fail >= 6 and ok == 0:
            print("  [WARN] オプションの窓口が使えないため、今日は飛ばす")
            break
        if time.time() - t0 > OPT_BUDGET:
            print(f"  [WARN] オプションの取得が{OPT_BUDGET}秒を超えたため、残りは飛ばす")
            break
        try:
            ed = (doc.get("earn") or [None])[0]
            if src == "Nasdaq":
                spot, opts = O.fetch_nasdaq(sym, today, etf=bool(doc.get("etf")), get=opt_get)
                spot = spot or (doc.get("ind") or {}).get("last")
                a = O.analyze(opts, spot, today, ed)
            else:
                opts = O.fetch_occ(sym, get=occ_get)
                spot = (doc.get("ind") or {}).get("last")
                v20 = (doc.get("ind") or {}).get("vol20")
                iv, ivs = (vix or {}).get(sym, (None, None))
                a = O.analyze(opts, spot, today, ed, iv_hint=iv or (v20 / 100 if v20 else None), iv_src=ivs)
            if a:
                a["updated"] = now.strftime("%Y-%m-%dT%H:%M+09:00")
                a["src"] = src
                eh = doc.get("earnhist")
                if a.get("earn_move") and eh:
                    a["earn_vs_hist"] = round(a["earn_move"]["move"] / eh["avg_abs"], 2) if eh["avg_abs"] else None
                a["text"] = O.words(a)
                a["read"] = O.reading(a, eh)
                doc["opt"] = a
                ok += 1
        except Exception as e:
            fail += 1
            if fail <= 3:
                print(f"  [WARN] {sym} のオプションを取れない({src}): {type(e).__name__}: {str(e)[:80]}")
        if sleep:
            time.sleep(sleep)
    for sym, doc in stocks.items():
        if doc.get("earnhist") and not doc.get("opt"):
            doc["earnhist"]["read"] = O.reading({}, doc["earnhist"])
    print(f"  オプション: {ok}銘柄(失敗 {fail}・{src})・決算の反応: {nh}銘柄")


def market_options(stocks, now=None):
    """index.json に載せる、市場全体のオプションと、7日以内の決算(予想変動幅・過去の反応・波及)"""
    now = now or datetime.now(JST)
    mk = {s: {k: stocks[s]["opt"].get(k) for k in ("spot", "near", "put_wall", "call_wall", "max_pain", "pc_oi", "pc_vol", "gex", "gamma_flip", "text")}
          for s in OPT_MARKET if s in stocks and stocks[s].get("opt")}
    soon = []
    for sym, d in stocks.items():
        e = d.get("earn")
        if not e or e[-1] is None or not (0 <= e[-1] <= 7):
            continue
        o, eh = d.get("opt") or {}, d.get("earnhist") or {}
        pk = eh.get("peer")
        soon.append({"sym": sym, "name": d["name"], "sector": d.get("sector"), "date": e[0], "when": e[1], "days": e[-1],
                     "move": (o.get("earn_move") or {}).get("move"), "hist_avg": eh.get("avg_abs"), "hist_n": eh.get("n"),
                     "peer": pk, "peer_avg": ((eh.get("peers") or {}).get(pk) or {}).get("avg_abs"),
                     "peer_same": ((eh.get("peers") or {}).get(pk) or {}).get("same_dir"), "peer_n": ((eh.get("peers") or {}).get(pk) or {}).get("n")})
    soon.sort(key=lambda x: (x["days"], -(x["move"] or 0)))
    return {"updated": now.strftime("%Y-%m-%dT%H:%M+09:00"), "market": mk, "earnings": soon[:20]}


def build(universe=UNIVERSE, chart=fetch_chart, ts=fetch_ts, sleep=0.3, now=None):
    now = now or datetime.now(JST)
    bench = {}
    for m, s in BENCH.items():
        try:
            bench[m] = chart(s, "2y")[1]
        except Exception as e:
            print(f"  [WARN] 指数 {s} を取れない: {e}")
    try:
        short, ndays = fetch_short_volume(now=now) if chart is fetch_chart else ({}, 0)
        print(f"  空売りの出来高: {ndays}日分・{len(short)}銘柄")
    except Exception as e:
        short = {}
        print(f"  [WARN] 空売りの出来高を取れない: {e}")
    try:
        earn, eok = fetch_earnings(now=now) if chart is fetch_chart else ({}, 0)
        print(f"  決算日(米国): {eok}日分・{len(earn)}銘柄")
    except Exception as e:
        earn = {}
        print(f"  [WARN] 決算日を取れない: {e}")
    got, qd = {}, {}
    for sym, ja, sector, mkt in universe:
        try:
            meta, rows = chart(sym, "2y")
            if len(rows) < 60:
                raise ValueError("日足が少ない")
            t = derive_ts(ts(sym), rows, meta.get("currency"), meta.get("splits"), meta.get("divs"), sym)
            got[sym] = (ja, sector, mkt, meta, rows, indicators(rows, bench.get(mkt)), valuation(t))
            qd[sym] = [x[0] for x in (t.get("quarterlyDilutedEPS") or t.get("quarterlyTotalRevenue") or t.get("quarterlyNetIncome") or [])]
        except Exception as e:
            print(f"  [WARN] {sym} を取れない: {type(e).__name__}: {e}")
        if sleep:
            time.sleep(sleep)
    # 業種の中央値(同じ市場・業種。3社未満なら市場をまたいで同じ業種名)
    def sec_med(sector, mkt):
        out = {}
        for k in ("pe", "ev_ebitda", "pb", "ps"):
            xs = [g[6][k] for g in got.values() if g[1] == sector and g[2] == mkt and g[6][k] and g[6][k] > 0]
            if len(xs) < 3:
                xs = [g[6][k] for g in got.values() if g[1] == sector and g[6][k] and g[6][k] > 0]
            out[k] = median(xs) if len(xs) >= 3 else None
        return out
    quality_rank([(g[2], g[1], g[6]) for g in got.values()])
    stocks, index = {}, []
    for sym, (ja, sector, mkt, meta, rows, ind, val) in got.items():
        sec = sec_med(sector, mkt)
        sv = short.get(sym.replace("-", ".")) if mkt == "us" else None
        ind["div_yield"] = div_yield(meta.get("divs"), rows)
        jd = judge(val, ind, sec, sector, sv, ind["div_yield"])
        doc = {
            "sym": sym, "name": ja, "en": meta.get("longName") or meta.get("shortName") or sym, "sector": sector, "mkt": mkt,
            "cur": meta.get("currency"), "exch": meta.get("fullExchangeName") or meta.get("exchangeName"), "updated": now.strftime("%Y-%m-%dT%H:%M+09:00"),
            "px": [[r[0], _r(r[1]), _r(r[2]), _r(r[3]), _r(r[4]), r[5]] for r in rows[-260:]],
            "ind": {k: (_r(v) if isinstance(v, float) else v) for k, v in ind.items()},
            "val": {k: (_r(v, 3) if isinstance(v, float) else v) for k, v in val.items()},
            "sec": {k: _r(v) for k, v in sec.items()}, "short_ratio": sv, "judge": jd,
            "earn": earn.get(sym) if mkt == "us" else None,
        }
        if doc["earn"]:
            dd = (datetime.strptime(doc["earn"][0], "%Y-%m-%d").date() - now.date()).days
            doc["earn"].append(dd)
            if 0 <= dd <= 14:
                jd["trader"] += f" 決算まであと{dd}日({doc['earn'][0]}{doc['earn'][1]})。決算の前後は値動きが大きくなり、判断の前提(利益の見込み)も変わり得るため、建てる量を控えるか、決算を待つのが定石です。"
        stocks[sym] = doc
        index.append({"sym": sym, "name": ja, "en": doc["en"], "sector": sector, "mkt": mkt, "label": jd["label"], "score": jd["score"],
                      "last": doc["ind"]["last"], "chg1": doc["ind"]["chg1"]})
    try:
        edocs, eidx = build_etfs(got, chart=chart, sleep=sleep, now=now) if chart is fetch_chart else ({}, [])
        stocks.update(edocs)
        index += eidx
        print(f"  ETF: {len(edocs)}/{len(ETFS)}")
    except Exception as e:
        print(f"  [WARN] ETFの判断に失敗(個別株は続ける): {type(e).__name__}: {e}")
    try:
        add_options(stocks, got, qd, bench, chart=chart, now=now) if chart is fetch_chart else None
    except Exception as e:
        print(f"  [WARN] オプションと決算の反応に失敗(判断は続ける): {type(e).__name__}: {e}")
    build.closes = {sym: [(r[0], r[4]) for r in g[4]] for sym, g in got.items()}
    build.bench = {m: [(r[0], r[4]) for r in rows] for m, rows in bench.items()}
    return stocks, sorted(index, key=lambda x: (x["mkt"], x["sym"]))


def quality(stocks):
    """データの質(2026-12-10、health.py が読む): PERを出せた個別株の割合と、判断に使えた要因の数の中央値。
    12/1〜12/7 は業績データが欠けて PER が全銘柄で出ず、要因が1つだけになっていたのに、処理は成功で終わっていた"""
    ind = [d for d in stocks.values() if "pe" in (d.get("val") or {}) and not d.get("etf")]
    if not ind:
        return {"n": 0, "pe_share": None, "factors_med": None}
    nf = sorted(sum(1 for p in (d.get("judge") or {}).get("parts", []) if p.get("w")) for d in ind)
    q = {"n": len(ind), "pe_share": round(sum(1 for d in ind if d["val"].get("pe") is not None) / len(ind), 3),
         "factors_med": nf[len(nf) // 2]}
    if q["pe_share"] < 0.5 or q["factors_med"] < 4:
        print(f"  [WARN] 業績データが欠けている疑い: PERを出せた割合 {q['pe_share']}・要因の数の中央値 {q['factors_med']}")
    return q


def write(out_dir, stocks, index, now=None, hist=None, track=None):
    now = now or datetime.now(JST)
    os.makedirs(out_dir, exist_ok=True)
    if hist is not None:
        with open(os.path.join(out_dir, "hist.json"), "w", encoding="utf-8") as f:
            json.dump(hist, f, ensure_ascii=False, separators=(",", ":"))
    os.makedirs(os.path.join(out_dir, "s"), exist_ok=True)
    for sym, d in stocks.items():
        with open(os.path.join(out_dir, "s", sym + ".json"), "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(out_dir, "index.json"), "w", encoding="utf-8") as f:
        json.dump({"updated": now.strftime("%Y-%m-%dT%H:%M+09:00"), "n": len(index), "stocks": index, "track": track,
                   "options": market_options(stocks, now), "quality": quality(stocks)}, f, ensure_ascii=False, separators=(",", ":"))


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "stock-out"
    prev = sys.argv[2] if len(sys.argv) > 2 else "prev-hist.json"   # ワークフローが前回の stock-data から取り出す
    t0 = time.time()
    stocks, index = build()
    hist = {"days": {}}
    try:
        with open(prev, encoding="utf-8") as f:
            hist = json.load(f)
        print(f"  判断の記録: {len(hist.get('days') or {})}日分を読んだ")
    except Exception as e:
        print(f"  判断の記録: 前回の分が無い・読めない({type(e).__name__})→ 今日から始める")
    if hist.get("v") != 2:   # 2026-12-08: 12/2〜12/7 は業績データが欠け、1要因だけの判断だったので記録を作り直す
        hist = {"v": 2, "days": {}}
    hist_record(hist, stocks)
    track, per = hist_evaluate(hist, getattr(build, "closes", {}), getattr(build, "bench", {}))
    for sym, xs in per.items():
        if sym in stocks:
            stocks[sym]["past"] = xs[-12:]
    print(f"  判断の答え合わせ: {track}")
    write(out, stocks, index, hist=hist, track=track)
    lab = {}
    for x in index:
        lab[x["label"]] = lab.get(x["label"], 0) + 1
    ne = sum(1 for x in index if x.get("etf"))
    print(f"✅ 銘柄の判断: 個別株 {len(stocks) - ne}/{len(UNIVERSE)}・ETF {ne}/{len(ETFS)} {lab}({time.time() - t0:.0f}秒)")
    if len([x for x in index if not x.get("etf")]) < len(UNIVERSE) * 0.6:
        raise SystemExit("取れた銘柄が少なすぎるため、置き換えない")
    q = quality(stocks)
    if q["pe_share"] is not None and q["pe_share"] < 0.3:
        # 2026-12-10: 業績データがほぼ全部欠けた日は、1要因だけの判断で前日の良いデータを上書きしない(12/1〜12/7 の故障)。ワークフローは失敗として残る
        raise SystemExit(f"PERを出せた個別株が{q['pe_share']:.0%}しかなく、業績データが欠けているため置き換えない")


if __name__ == "__main__":
    main()
