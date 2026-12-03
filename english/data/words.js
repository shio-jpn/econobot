/* 単語データ(1行 = 「英語:意味」)
   段階: S1 中学1〜2年の基本 / S2 中学3年までの残り / S3 高校基礎の高頻度語 / C 会話でそのまま使うチャンク(かたまり表現)
   話し言葉の95%を聞き取るのに必要とされる 2,000〜3,000語族(Nation 2006, van Zeeland & Schmitt 2012)を目標に、
   S1→S2→S3→C の順に出す。足りない分は「設定 > 単語を追加」から CSV で足せる(NGSL・市販の単語帳の範囲など)。 */
window.WORD_STAGES = [
  { id: 'S1', name: '中学基礎(中1〜2)', note: '日常の8割はこの語で話せる' },
  { id: 'S2', name: '中学仕上げ(中3)', note: '気持ち・理由・経験を言う語' },
  { id: 'S3', name: '高校基礎の高頻度語', note: '会話・ニュースで頻出' },
  { id: 'C',  name: '会話チャンク', note: '単語でなく、かたまりで口から出す' }
];

window.WORD_RAW = {
S1: `
I:私は
you:あなた(たち)
he:彼は
she:彼女は
it:それは
we:私たちは
they:彼らは
this:これ
that:あれ・それ
these:これら
those:あれら
what:何
who:誰
where:どこ
when:いつ
why:なぜ
how:どのように
which:どちら
be:〜である・いる
have:持っている・食べる
do:する
go:行く
come:来る
get:手に入れる・〜になる
make:作る・〜させる
take:取る・持っていく・(時間が)かかる
give:与える
see:見る・会う・わかる
look:見る・〜に見える
watch:じっと見る
hear:聞こえる
listen:聞く
say:言う
tell:伝える
talk:話す
speak:(言語を)話す
know:知っている
think:思う・考える
want:欲しい
like:好きだ
love:大好きだ
need:必要とする
use:使う
help:手伝う・助ける
work:働く・うまくいく
play:遊ぶ・(競技を)する・演奏する
study:勉強する
learn:学ぶ・身につける
read:読む
write:書く
eat:食べる
drink:飲む
cook:料理する
buy:買う
sell:売る
pay:払う
open:開ける
close:閉める
start:始める
begin:始める
finish:終える
stop:止める・やめる
wait:待つ
walk:歩く
run:走る
swim:泳ぐ
sit:座る
stand:立つ
sleep:眠る
live:住む・生きる
stay:滞在する・とどまる
leave:去る・出発する・置いていく
arrive:到着する
visit:訪れる
meet:会う
call:電話する・呼ぶ
ask:たずねる・頼む
answer:答える
try:やってみる
put:置く
bring:持ってくる
send:送る
show:見せる
teach:教える
understand:理解する
remember:覚えている・思い出す
forget:忘れる
feel:感じる
find:見つける・わかる
keep:保つ・続ける
let:〜させる
become:〜になる
change:変える・変わる
move:動く・引っ越す
turn:曲がる・向きを変える
win:勝つ
lose:負ける・失う
enjoy:楽しむ
clean:きれいにする・きれいな
wash:洗う
wear:着ている
carry:運ぶ
catch:捕まえる・(乗り物に)間に合う
draw:描く
sing:歌う
dance:踊る
fly:飛ぶ
drive:運転する
ride:乗る
grow:育つ・育てる
hope:望む
plan:計画(する)
practice:練習(する)
travel:旅行(する)
cry:泣く
laugh:笑う
smile:ほほえむ
worry:心配する
hurry:急ぐ
share:共有する・分ける
check:確認する
choose:選ぶ
decide:決める
agree:賛成する
believe:信じる
happen:起こる
build:建てる
break:壊す
fall:落ちる
hold:持つ・開催する
join:参加する
miss:恋しく思う・乗り遅れる
mean:意味する
spend:(時間・お金を)使う
borrow:借りる
lend:貸す
die:死ぬ
kill:殺す
fight:戦う
person:人
people:人々
man:男性
woman:女性
child:子ども
children:子どもたち
boy:男の子
girl:女の子
baby:赤ちゃん
family:家族
father:父
mother:母
parent:親
brother:兄・弟
sister:姉・妹
friend:友達
teacher:先生
student:生徒・学生
doctor:医者
name:名前
house:家
home:家・家庭
room:部屋
school:学校
class:授業・クラス
station:駅
hospital:病院
library:図書館
park:公園
shop:店
store:店
restaurant:レストラン
office:事務所・会社
city:都市
town:町
country:国・田舎
world:世界
place:場所
street:通り
road:道路
car:車
bus:バス
train:電車
bike:自転車
plane:飛行機
door:ドア
window:窓
desk:机
chair:椅子
table:テーブル
bed:ベッド
book:本
pen:ペン
bag:かばん
phone:電話
computer:コンピューター
picture:写真・絵
money:お金
food:食べ物
water:水
rice:米・ご飯
bread:パン
milk:牛乳
tea:お茶
coffee:コーヒー
breakfast:朝食
lunch:昼食
dinner:夕食
fruit:果物
apple:りんご
fish:魚
meat:肉
egg:卵
time:時間・〜回
day:日
week:週
month:月
year:年
hour:1時間
minute:分
morning:朝
afternoon:午後
evening:夕方
night:夜
today:今日
tomorrow:明日
yesterday:昨日
weekend:週末
spring:春
summer:夏
fall:秋
winter:冬
weather:天気
rain:雨・雨が降る
snow:雪
sun:太陽
sky:空
sea:海
river:川
mountain:山
tree:木
flower:花
animal:動物
dog:犬
cat:猫
bird:鳥
head:頭
face:顔
eye:目
ear:耳
hand:手
foot:足
body:体
heart:心・心臓
music:音楽
song:歌
movie:映画
game:試合・ゲーム
sport:スポーツ
team:チーム
job:仕事
work:仕事
homework:宿題
idea:考え・アイデア
question:質問
problem:問題
answer:答え
story:話・物語
word:単語・言葉
language:言語
English:英語
Japanese:日本語・日本人
way:道・方法
thing:もの・こと
part:部分
kind:種類・親切な
number:数・番号
color:色
good:よい
bad:悪い
big:大きい
small:小さい
long:長い
short:短い・背が低い
tall:背が高い
high:高い
low:低い
new:新しい
old:古い・年をとった
young:若い
hot:暑い・熱い
cold:寒い・冷たい
warm:暖かい
cool:涼しい・かっこいい
nice:すてきな
great:すばらしい
beautiful:美しい
pretty:かわいい・かなり
happy:幸せな・うれしい
sad:悲しい
glad:うれしい
sorry:すまない・残念な
tired:疲れた
hungry:空腹の
busy:忙しい
free:暇な・無料の
easy:簡単な
difficult:難しい
hard:難しい・一生懸命に・かたい
interesting:おもしろい(興味深い)
fun:楽しい(こと)
favorite:お気に入りの
important:大切な
popular:人気のある
famous:有名な
different:違う
same:同じ
right:正しい・右
wrong:間違った
left:左
fast:速い・速く
slow:遅い
early:早い・早く
late:遅い・遅れて
many:多くの(数)
much:多くの(量)・とても
few:少しの(数)
little:少しの(量)・小さい
all:すべての
some:いくつかの
any:何か・どれでも
every:毎〜・すべての
each:それぞれの
other:他の
another:もう一つの
next:次の
last:最後の・この前の
first:最初の
only:ただ〜だけ
very:とても
too:〜も・〜すぎる
also:〜もまた
really:本当に
always:いつも
usually:ふつうは
often:よく・しばしば
sometimes:ときどき
never:一度も〜ない
again:もう一度
still:まだ
already:すでに
just:ちょうど・ただ
now:今
then:そのとき・それから
soon:すぐに
here:ここ
there:そこ
together:一緒に
maybe:たぶん
well:上手に・ええと
about:〜について・約
after:〜の後に
before:〜の前に
because:なぜなら
but:しかし
so:だから・とても
if:もし〜なら
or:または
and:そして
with:〜と一緒に
without:〜なしで
for:〜のために・〜の間
from:〜から
to:〜へ
in:〜の中に
on:〜の上に
at:〜で(地点・時刻)
by:〜によって・〜までに
under:〜の下に
near:〜の近くに
between:〜の間に
during:〜の間ずっと
until:〜まで
`,
S2: `
experience:経験(する)
explain:説明する
describe:描写する・説明する
introduce:紹介する
invite:招待する
prepare:準備する
protect:守る
save:救う・節約する・保存する
receive:受け取る
report:報告(する)
solve:解決する
improve:向上させる
increase:増える
reduce:減らす
compare:比べる
continue:続ける
create:創造する
develop:発達させる・開発する
discover:発見する
excite:わくわくさせる
surprise:驚かせる
realize:気づく・実現する
imagine:想像する
suggest:提案する
support:支える・支持する
respect:尊敬(する)
promise:約束(する)
mistake:間違い
reason:理由
example:例
information:情報
future:未来
past:過去
history:歴史
culture:文化
nature:自然
environment:環境
energy:エネルギー
health:健康
life:生活・人生
death:死
war:戦争
peace:平和
power:力
voice:声
volunteer:ボランティア
event:行事・出来事
festival:祭り
trip:旅行
dream:夢(を見る)
goal:目標
chance:機会・可能性
choice:選択
action:行動
message:伝言
letter:手紙
speech:スピーチ
news:ニュース
society:社会
community:地域社会
government:政府
system:制度・仕組み
technology:技術
science:科学
machine:機械
robot:ロボット
internet:インターネット
website:ウェブサイト
product:製品
price:値段
company:会社
business:仕事・商売
area:地域
space:空間・宇宙
earth:地球
island:島
forest:森
village:村
field:畑・分野
ground:地面
air:空気
fire:火
plastic:プラスチック
paper:紙
trash:ごみ
uniform:制服
member:一員
leader:指導者
player:選手
artist:芸術家
writer:作家
scientist:科学者
engineer:技術者
nurse:看護師
farmer:農家
customer:客
guest:客
foreigner:外国人
neighbor:隣人
grandparent:祖父母
husband:夫
wife:妻
relationship:関係
group:集団
foreign:外国の
international:国際的な
local:地元の
public:公共の
special:特別な
natural:自然な
traditional:伝統的な
modern:現代の
useful:役に立つ
careful:注意深い
dangerous:危険な
safe:安全な
healthy:健康な
sick:病気の
strong:強い
weak:弱い
rich:裕福な
poor:貧しい・下手な
kind:親切な
friendly:友好的な
shy:恥ずかしがりの
quiet:静かな
loud:うるさい
clear:明らかな
simple:単純な
real:本当の
true:本当の
possible:可能な
impossible:不可能な
necessary:必要な
enough:十分な
whole:全体の
own:自分自身の
main:主な
several:いくつかの
most:ほとんどの・最も
less:より少ない
least:最も少ない
better:よりよい
best:最もよい
worse:より悪い
worst:最も悪い
afraid:怖がって・残念ながら
excited:わくわくした
surprised:驚いた
interested:興味がある
worried:心配して
bored:退屈した
nervous:緊張した
proud:誇りに思う
angry:怒った
lonely:さびしい
ready:準備ができた
sure:確かな
able:〜できる
alone:ひとりで
abroad:海外へ
almost:ほとんど
especially:特に
actually:実は
finally:ついに
suddenly:突然
probably:おそらく
even:〜でさえ
however:しかしながら
instead:その代わりに
anyway:とにかく
though:〜だけれども
although:〜だけれども
since:〜以来・〜なので
while:〜する間に
unless:〜しない限り
across:〜を横切って
along:〜に沿って
around:〜の周りに・約
through:〜を通って
against:〜に反対して
behind:〜の後ろに
among:〜の間で(3つ以上)
toward:〜の方へ
anything:何か・何でも
something:何か
nothing:何もない
everything:すべて
someone:誰か
everyone:みんな
anyone:誰か・誰でも
somewhere:どこかで
nowhere:どこにも〜ない
`,
S3: `
achieve:達成する
affect:影響する
allow:許す・可能にする
apply:申し込む・当てはまる
appreciate:感謝する・正しく評価する
approach:近づく・取り組み方
argue:言い争う・主張する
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
recommend:勧める
refuse:断る
regret:後悔する
relax:くつろぐ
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
apologize:謝る
admit:認める
deny:否定する
doubt:疑う
hate:ひどく嫌う
mind:気にする・心
bother:悩ませる・わざわざ〜する
afford:〜する余裕がある
waste:無駄にする
fix:直す
cancel:取り消す
book:予約する
order:注文(する)・命令
deliver:配達する
charge:料金・請求する・充電する
contact:連絡(する)
confirm:確認する
reply:返事(をする)
update:更新(する)
upload:アップロードする
download:ダウンロードする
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
level:水準
matter:問題・重要である
method:方法
opinion:意見
opportunity:機会
patient:患者・忍耐強い
pattern:型・模様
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
schedule:予定(表)
skill:技能
situation:状況
solution:解決策
source:源・情報源
stress:ストレス
subject:話題・教科
success:成功
task:任務・作業
topic:話題
trend:傾向
value:価値
view:眺め・見方
meeting:会議
appointment:(人と会う)約束・予約
deadline:締め切り
document:書類
email:メール
project:計画・事業
client:顧客
colleague:同僚
boss:上司
manager:管理者
staff:職員
department:部門
interview:面接
presentation:発表
discount:割引
receipt:領収書
reservation:予約
luggage:手荷物
passport:旅券
flight:航空便
airport:空港
hotel:ホテル
ticket:切符
menu:メニュー
bill:請求書・会計
change:おつり・変化
direction:道順
traffic:交通
accident:事故
medicine:薬
fever:熱
headache:頭痛
appetite:食欲
available:利用できる・手が空いている
basic:基本の
certain:確かな・ある〜
common:よくある・共通の
comfortable:快適な
complete:完全な・完成させる
convenient:便利な
current:現在の
due:〜のため・期限の
efficient:効率的な
essential:不可欠な
exact:正確な
familiar:よく知っている
fair:公平な
flexible:柔軟な
general:一般的な
huge:巨大な
ideal:理想的な
likely:ありそうな
major:主要な
minor:小さい方の
negative:否定的な
obvious:明らかな
original:元の・独創的な
particular:特定の
personal:個人の
physical:身体の
positive:前向きな
practical:実用的な
previous:前の
private:私的な
professional:職業上の・プロの
recent:最近の
regular:定期的な・ふつうの
responsible:責任がある
serious:真剣な・深刻な
similar:似ている
specific:具体的な
standard:標準(の)
terrible:ひどい
typical:典型的な
various:さまざまな
awesome:すごい
awkward:気まずい
amazing:驚くほどすばらしい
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
C: `
How's it going?:調子どう?
What do you do?:お仕事は何をしていますか
I'm into ~:〜にはまっている
I'm not sure.:よくわからない
It depends.:場合によるね
That makes sense.:なるほど(筋が通る)
I see what you mean.:言いたいことはわかる
Could you say that again?:もう一度言ってもらえますか
What do you mean by ~?:〜ってどういう意味?
How do you say ~ in English?:〜は英語で何と言いますか
Let me think.:ちょっと考えさせて
I'd like to ~:〜したいのですが
Would you like to ~?:〜しませんか
Do you want me to ~?:〜しましょうか
Can I ask you something?:ちょっと聞いてもいい?
I was wondering if ~:〜していただけないかと思いまして
It's up to you.:あなた次第だよ
No problem.:問題ないよ
Sounds good.:いいね
I'm looking forward to ~:〜を楽しみにしている
I'm used to ~ing:〜するのに慣れている
I used to ~:以前はよく〜していた
I'm about to ~:今〜するところだ
I have to ~:〜しなければならない
I don't have to ~:〜する必要はない
You should ~:〜したほうがいい
I'd rather ~:むしろ〜したい
I feel like ~ing:〜したい気分だ
It's worth ~ing:〜する価値がある
It takes ~ to …:…するのに〜かかる
What I mean is ~:私が言いたいのは〜
The thing is, ~:実はね、〜
To be honest, ~:正直に言うと〜
In my opinion, ~:私の意見では〜
For example, ~:たとえば〜
On the other hand, ~:一方で〜
As far as I know, ~:私の知る限り〜
It seems like ~:〜みたいだね
I'm afraid ~:残念ながら〜
I'm glad to hear that.:それを聞いてうれしい
That's too bad.:それは残念
I can't wait.:待ちきれない
I have no idea.:さっぱりわからない
It doesn't matter.:どうでもいいよ(問題ない)
Never mind.:気にしないで
Take your time.:ゆっくりでいいよ
Go ahead.:どうぞ
Here you are.:はい、どうぞ(渡すとき)
Help yourself.:ご自由にどうぞ
Excuse me, ~:すみません、〜
Is it okay if I ~?:〜してもいいですか
Do you mind if I ~?:〜してもかまいませんか
How about ~?:〜はどう?
Why don't we ~?:〜しようよ
What's wrong?:どうしたの?
What happened?:何があったの?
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
of course:もちろん
as soon as ~:〜するとすぐに
as long as ~:〜する限り
even if ~:たとえ〜でも
so that ~:〜するように
in order to ~:〜するために
be good at ~:〜が得意だ
be interested in ~:〜に興味がある
be afraid of ~:〜を怖がる
be proud of ~:〜を誇りに思う
be tired of ~:〜にうんざりしている
get used to ~:〜に慣れる
look forward to ~:〜を楽しみに待つ
take care of ~:〜の世話をする
look for ~:〜を探す
look after ~:〜の面倒を見る
look up ~:〜を調べる
pick up ~:〜を拾う・迎えに行く
give up ~:〜をあきらめる
find out ~:〜を見つけ出す・知る
figure out ~:〜を理解する・解決する
come up with ~:〜を思いつく
run out of ~:〜を切らす
put off ~:〜を延期する
turn on ~:〜をつける
turn off ~:〜を消す
check in:チェックインする
work out:運動する・うまくいく
hang out:ぶらぶら遊ぶ
show up:現れる
catch up:追いつく・近況を話す
make sense:筋が通る
make a mistake:間違える
make a decision:決断する
take a break:休憩する
take a look:見てみる
have a good time:楽しく過ごす
`
};
