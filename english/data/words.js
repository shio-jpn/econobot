/* 単語データ(1行 = 「英語:意味」)
   レベル: 中学英語は一通り知っている大人が前提(当たり前の語・中学の基本語は入れない)。
   優先: 日常生活で実際に使う語(D)→ 句動詞(P)→ 会話チャンク(C)→ 高校〜大学基礎の高頻度語(S3)→ 中学で習うが使いこなせない語(S2)。
   話し言葉の95%を聞き取るのに必要とされる 2,000〜3,000語族(Nation 2006, van Zeeland & Schmitt 2012)の上の方を、
   日常の話題で使う順に出す。足りない分は「計画 > 単語を追加」から CSV で足せる。 */
window.WORD_STAGES = [
  { id: 'D', name: '日常生活の語（B1〜B2）', note: '家・通勤・仕事・お金・体調・気持ち・人間関係・スマホ・旅など、毎日の話題で使う語です' },
  { id: 'P', name: '日常の句動詞', note: 'get over / put up with など、会話でよく使う動詞のかたまりです' },
  { id: 'C', name: '会話チャンク', note: '単語ではなく、かたまりのまま口から出せるようにします' },
  { id: 'S3', name: '高校〜大学基礎の高頻度語', note: '意見・説明・仕事の話でよく出てくる語です' },
  { id: 'S2', name: '中学で習うが使いこなせない語', note: 'however / unless / realize など、言えるようになると表現の幅が広がる語です' }
];

window.WORD_RAW = {
D: `
commute:通勤(する)
errand:用事・使い走り
chore:家事・雑用
grocery:食料品(groceries)
leftovers:残り物
laundry:洗濯(物)
dishes:食器(do the dishes=皿洗い)
mess:散らかり・めちゃくちゃ
tidy:片づいた・片づける
spill:こぼす
stain:しみ
leak:漏れる・漏れ
plug in:コンセントに差す
charger:充電器
signal:電波・合図
account:口座・アカウント
subscription:定期購読・サブスク
refund:返金(する)
exchange:交換(する)・両替
installment:分割払い
budget:予算
expense:出費
bill:請求書・会計
rent:家賃・賃借する
landlord:大家
lease:賃貸契約
utility:公共料金(utilities)
insurance:保険
tax:税金
fee:料金・手数料
fare:運賃
crowded:混んでいる
packed:ぎゅうぎゅうの
delay:遅れ・遅らせる
transfer:乗り換える・振り込む
platform:(駅の)ホーム
rush hour:ラッシュアワー
round trip:往復
one-way:片道の
destination:目的地
detour:回り道
shortcut:近道
traffic jam:渋滞
parking lot:駐車場
pedestrian:歩行者
intersection:交差点
sidewalk:歩道
nearby:近くの・近くに
neighborhood:近所・地域
downtown:中心街(へ)
suburb:郊外
apartment:アパート・マンション
furniture:家具
appliance:家電
fridge:冷蔵庫
microwave:電子レンジ
sink:流し
faucet:蛇口
outlet:コンセント・店舗
garbage:ごみ
recycle:リサイクルする
ingredient:材料
recipe:作り方・レシピ
flavor:味・風味
spicy:辛い
bitter:苦い
sour:すっぱい
greasy:脂っこい
bland:味が薄い
raw:生の
frozen:冷凍の
expire:期限が切れる
portion:一人前・部分
takeout:持ち帰り
order in:出前を取る
reservation:予約
cuisine:料理(様式)
craving:無性に食べたい気持ち
starving:お腹ぺこぺこの
awake:目が覚めている
nap:昼寝(する)
alarm:目覚まし
oversleep:寝坊する
stay up:夜更かしする
jet lag:時差ぼけ
stretch:ストレッチする・伸ばす
sore:筋肉痛の・ひりひりする
injury:けが
hurt:痛む・傷つける
sprain:ねんざ(する)
bruise:あざ
cough:せき(をする)
sneeze:くしゃみ(をする)
runny nose:鼻水
sore throat:のどの痛み
allergy:アレルギー
symptom:症状
prescription:処方箋
pharmacy:薬局
checkup:健康診断
dentist:歯医者
recover:回復する
diet:食事・ダイエット
weight:体重
gain weight:太る
lose weight:やせる
skin:肌
haircut:散髪
outfit:服装・一式
casual:くだけた・普段着の
formal:改まった
fit:(サイズが)合う
loose:ゆるい
tight:きつい
brand-new:新品の
second-hand:中古の
bargain:お買い得品
on sale:セール中で・発売中で
sold out:売り切れの
in stock:在庫がある
afford:〜する余裕がある
reasonable:手頃な・筋の通った
worth:価値がある
waste:無駄(にする)
save up:貯金する
loan:ローン・貸付
debt:借金
earn:稼ぐ
income:収入
raise:昇給・上げる・育てる
overtime:残業
shift:シフト・交代勤務
day off:休日
paid leave:有給休暇
sick day:病欠
remote:遠隔の(work remotely=在宅勤務)
coworker:同僚
supervisor:上司
promotion:昇進
transfer:異動(する)
resign:辞職する
quit:やめる
hire:雇う
fire:解雇する
apply for:〜に申し込む
résumé:履歴書
experience:経験
responsibility:責任
workload:仕事量
priority:優先事項
agenda:議題
minutes:議事録
follow-up:追加の連絡・事後の
feedback:意見・感想
proposal:提案(書)
estimate:見積もり・見積もる
invoice:請求書
contract:契約(書)
negotiate:交渉する
deal with:〜に対処する
postpone:延期する
reschedule:予定を変更する
on time:時間どおりに
in advance:前もって
behind schedule:予定より遅れて
ahead of:〜より先に
urgent:急ぎの
due:締め切りの(due tomorrow)
brief:短い・要点を伝える
summary:要約
attach:添付する
forward:転送する
reply all:全員に返信する
reminder:催促・念押し
notification:通知
schedule:予定を組む
available:手が空いている・利用できる
productive:はかどる・生産的な
efficient:効率的な
distracted:気が散って
focus on:〜に集中する
procrastinate:先延ばしにする
burn out:燃え尽きる
stressed out:ストレスがたまった
overwhelmed:いっぱいいっぱいの
motivated:やる気がある
confident:自信がある
anxious:不安な
annoyed:いらっとした
irritated:いらいらした
jealous:うらやましい・嫉妬した
impressed:感心した
moved:感動した
touched:心を打たれた
thrilled:大喜びの
satisfied:満足した
curious:好奇心がある・気になる
homesick:ホームシックの
nostalgic:懐かしい
mood:気分
temper:機嫌・かんしゃく
personality:性格
outgoing:社交的な
reserved:控えめな
easygoing:のんびりした・おおらかな
stubborn:頑固な
generous:気前のよい
considerate:思いやりのある
reliable:頼りになる
honest:正直な
polite:礼儀正しい
rude:失礼な
selfish:自分勝手な
mature:大人の・成熟した
humble:謙虚な
sensitive:敏感な・傷つきやすい
hang out with:〜と遊ぶ
get along with:〜と仲良くやる
date:デート(する)・日付
break up:別れる
argue:口げんかする
apologize:謝る
forgive:許す
trust:信頼(する)
rely on:〜に頼る
favor:頼みごと(do me a favor)
invite:招待する
host:もてなす・主催者
gathering:集まり
reunion:同窓会・再会
celebrate:祝う
anniversary:記念日
congratulations:おめでとう
condolences:お悔やみ
funeral:葬式
relative:親戚
in-laws:義理の家族
sibling:兄弟姉妹
toddler:よちよち歩きの幼児
spare time:空き時間
binge-watch:一気見する
episode:(番組の)1話
series:シリーズ・連続番組
spoiler:ネタバレ
recommend:勧める
review:批評・レビュー(する)
rating:評価
trend:流行
viral:(ネットで)拡散した
scroll:スクロールする
sign up:登録する
crash:(アプリが)落ちる・衝突
freeze:固まる
reboot:再起動する
backup:予備・バックアップ
weather forecast:天気予報
humid:蒸し暑い
chilly:肌寒い
freezing:凍えるほど寒い
pouring:どしゃ降りの
typhoon:台風
earthquake:地震
heat wave:猛暑
sunscreen:日焼け止め
sightseeing:観光
souvenir:お土産
itinerary:旅程
check out:チェックアウトする・見てみる
book:予約する
cancel:取り消す
upgrade:上位のものに替える
aisle seat:通路側の席
window seat:窓側の席
boarding pass:搭乗券
customs:税関
currency:通貨
crowd:人混み
line:列(wait in line)
queue:列(英)・並ぶ
lost and found:遺失物取扱所
emergency:緊急
`,
P: `
get over:(病気・失恋を)乗り越える
get together:集まる
get rid of:〜を捨てる・取り除く
take off:脱ぐ・離陸する・休みを取る
take over:引き継ぐ
take out:取り出す・連れ出す
put away:片づける
put up with:〜を我慢する
set up:設定する・準備する
set off:出発する
come across:偶然見つける
come over:家に寄る
go over:見直す
go through:経験する・目を通す
go on:続く・起こる
carry on:続ける
fill in:記入する・代理を務める
fill out:(書類に)記入する
hand in:提出する
drop by:立ち寄る
drop off:(人・物を)降ろす・届ける
pick out:選ぶ
point out:指摘する
sort out:整理する・解決する
work on:〜に取り組む
think over:よく考える
bring up:(話題を)持ち出す・育てる
call back:折り返し電話する
call off:中止する
cut down on:〜を減らす
end up:結局〜になる
dress up:着飾る
use up:使い切る
run into:偶然会う
look into:調べる
look up to:尊敬する
look down on:見下す
turn down:断る・音を下げる
turn up:現れる・音を上げる
show off:見せびらかす
calm down:落ち着く
cheer up:元気を出す
speak up:大きな声で言う・意見を言う
keep up with:〜についていく
fall behind:遅れをとる
back up:裏付ける・バックアップする
break down:故障する・泣き崩れる
pass out:気を失う
stand out:目立つ
wear out:すり減る・疲れ果てさせる
`,
C: `
I'm into ~:〜にはまっている
I'm not sure.:よくわからない
It depends.:場合によるね
That makes sense.:なるほど(筋が通る)
I see what you mean.:言いたいことはわかる
Could you say that again?:もう一度言ってもらえますか
What do you mean by ~?:〜ってどういう意味?
How do you say ~ in English?:〜は英語で何と言いますか
Let me think.:ちょっと考えさせて
Do you want me to ~?:〜しましょうか
Can I ask you something?:ちょっと聞いてもいい?
I was wondering if ~:〜していただけないかと思いまして
It's up to you.:あなた次第だよ
I'm looking forward to ~:〜を楽しみにしている
I'm used to ~ing:〜するのに慣れている
I used to ~:以前はよく〜していた
I'm about to ~:今〜するところだ
I'd rather ~:むしろ〜したい
I feel like ~ing:〜したい気分だ
It's worth ~ing:〜する価値がある
It takes ~ to …:…するのに〜かかる
What I mean is ~:私が言いたいのは〜
The thing is, ~:実はね、〜
To be honest, ~:正直に言うと〜
In my opinion, ~:私の意見では〜
On the other hand, ~:一方で〜
As far as I know, ~:私の知る限り〜
It seems like ~:〜みたいだね
I'm afraid ~:残念ながら〜
I'm glad to hear that.:それを聞いてうれしい
I have no idea.:さっぱりわからない
It doesn't matter.:どうでもいいよ(問題ない)
Take your time.:ゆっくりでいいよ
Help yourself.:ご自由にどうぞ
Is it okay if I ~?:〜してもいいですか
Do you mind if I ~?:〜してもかまいませんか
Why don't we ~?:〜しようよ
How was your ~?:〜はどうだった?
What are you up to?:何してるの?
I'm on my way.:今向かってる
I'll get back to you.:あとで連絡します
Let me know if ~:〜なら知らせて
Keep in touch.:連絡を取り合おう
It was nice talking to you.:話せてよかった
Have a good one.:よい一日を
by the way:ところで
at least:少なくとも
in fact:実際には
after all:結局
as soon as ~:〜するとすぐに
as long as ~:〜する限り
even if ~:たとえ〜でも
so that ~:〜するように
in order to ~:〜するために
be proud of ~:〜を誇りに思う
be tired of ~:〜にうんざりしている
get used to ~:〜に慣れる
look forward to ~:〜を楽しみに待つ
find out ~:〜を見つけ出す・知る
figure out ~:〜を理解する・解決する
come up with ~:〜を思いつく
run out of ~:〜を切らす
put off ~:〜を延期する
show up:現れる
catch up:追いつく・近況を話す
make sense:筋が通る
make a decision:決断する
take a look:見てみる
`,
S3: `
achieve:達成する
affect:影響する
allow:許す・可能にする
apply:申し込む・当てはまる
appreciate:感謝する・正しく評価する
approach:近づく・取り組み方
assume:思い込む・前提とする
attend:出席する
avoid:避ける
belong:属する
consider:よく考える
contain:含む
contribute:貢献する
convince:納得させる
deal:扱う・取引
deserve:値する
determine:決定する
encourage:励ます
expect:予期する・期待する
express:表現する
focus:集中する
handle:扱う・対処する
identify:特定する
include:含む
indicate:示す
involve:関わらせる・含む
manage:どうにか〜する・管理する
mention:言及する
notice:気づく
obtain:得る
offer:申し出る・提供する
own:所有する
perform:行う・演じる
prefer:より好む
prevent:防ぐ
produce:生産する
provide:提供する
recognize:認識する
refuse:断る
regret:後悔する
rely:頼る
remain:残る・〜のままである
replace:取り替える
require:必要とする
search:探す
seem:〜のようだ
suffer:苦しむ
suppose:〜だと思う
treat:扱う・おごる
complain:不平を言う
admit:認める
deny:否定する
doubt:疑う
hate:ひどく嫌う
mind:気にする・心
bother:悩ませる・わざわざ〜する
fix:直す
order:注文(する)・命令
deliver:配達する
charge:料金・請求する・充電する
contact:連絡(する)
confirm:確認する
reply:返事(をする)
search:検索(する)
ability:能力
advantage:有利な点
advice:助言
amount:量
attention:注意
attitude:態度
background:背景
balance:均衡・残高
behavior:ふるまい
benefit:利益・恩恵
career:経歴・職業
cause:原因・引き起こす
condition:状態・条件
conversation:会話
cost:費用・(費用が)かかる
decision:決定
detail:詳細
difference:違い
direction:方向
effect:効果・影響
effort:努力
emotion:感情
expert:専門家
fact:事実
factor:要因
feature:特徴
habit:習慣
impact:影響
issue:問題・論点
knowledge:知識
matter:問題・重要である
method:方法
opinion:意見
opportunity:機会
patient:患者・忍耐強い
period:期間
point:要点・点
policy:方針
pressure:圧力
process:過程
purpose:目的
quality:質
quantity:量
range:範囲
rate:割合・料金
reaction:反応
research:研究
resource:資源
result:結果
risk:危険
role:役割
rule:規則
salary:給料
situation:状況
solution:解決策
source:源・情報源
subject:話題・教科
success:成功
task:任務・作業
value:価値
view:眺め・見方
appointment:(人と会う)約束・予約
deadline:締め切り
document:書類
client:顧客
colleague:同僚
department:部門
receipt:領収書
luggage:手荷物
flight:航空便
change:おつり・変化
direction:道順
traffic:交通
accident:事故
appetite:食欲
basic:基本の
certain:確かな・ある〜
common:よくある・共通の
comfortable:快適な
complete:完全な・完成させる
convenient:便利な
current:現在の
essential:不可欠な
exact:正確な
familiar:よく知っている
fair:公平な
flexible:柔軟な
general:一般的な
huge:巨大な
likely:ありそうな
major:主要な
minor:小さい方の
obvious:明らかな
original:元の・独創的な
particular:特定の
personal:個人の
physical:身体の
practical:実用的な
previous:前の
private:私的な
recent:最近の
regular:定期的な・ふつうの
responsible:責任がある
serious:真剣な・深刻な
similar:似ている
specific:具体的な
terrible:ひどい
typical:典型的な
various:さまざまな
awkward:気まずい
confused:混乱した
disappointed:がっかりした
embarrassed:恥ずかしい
frustrated:いらいらした
grateful:感謝している
relieved:ほっとした
upset:動揺した
exhausted:疲れ果てた
according:〜によれば(according to)
anyway:とにかく
apparently:どうやら〜らしい
basically:基本的に
definitely:確かに・絶対に
eventually:結局
exactly:その通り・正確に
generally:一般に
honestly:正直に言うと
immediately:すぐに
lately:最近
nearly:ほとんど
otherwise:さもなければ
perhaps:もしかすると
quite:かなり
rather:むしろ・やや
recently:最近
seriously:本気で・深刻に
totally:完全に
therefore:したがって
whether:〜かどうか
despite:〜にもかかわらず
`,
S2: `
describe:描写する・説明する
protect:守る
solve:解決する
improve:向上させる
increase:増える
reduce:減らす
compare:比べる
realize:気づく・実現する
imagine:想像する
suggest:提案する
support:支える・支持する
respect:尊敬(する)
promise:約束(する)
environment:環境
society:社会
community:地域社会
government:政府
relationship:関係
necessary:必要な
whole:全体の
several:いくつかの
especially:特に
actually:実は
suddenly:突然
probably:おそらく
however:しかしながら
instead:その代わりに
though:〜だけれども
although:〜だけれども
unless:〜しない限り
toward:〜の方へ
`
};
