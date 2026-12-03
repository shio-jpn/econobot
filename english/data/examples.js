/* 単語ごとの例文(すべてオリジナル)。1行 = 「単語|例文|訳」。例文の [ ] の部分がその語(形が変わったものも含む)。
   初めて見る時は例文で場面ごと覚え、2回目以降は [ ] を穴にした穴埋めでも出す。 */
window.EXAMPLES_RAW = `
commute|My [commute] takes about an hour each way.|通勤は片道1時間くらいかかる。
errand|I have to run a few [errands] after work.|仕事のあと、いくつか用事を済ませないといけない。
chore|I usually do the [chores] on Sunday morning.|家事はたいてい日曜の朝にやる。
grocery|Can you pick up some [groceries] on your way home?|帰りに食料品を買ってきてくれる?
leftovers|I'm just going to eat [leftovers] tonight.|今夜は残り物で済ませるよ。
laundry|I need to do the [laundry] before it rains.|雨が降る前に洗濯しなきゃ。
dishes|It's your turn to do the [dishes].|皿洗いは君の番だよ。
mess|Sorry about the [mess]. I didn't have time to clean.|散らかっててごめん。片づける時間がなくて。
tidy|My room is never [tidy] for more than a day.|私の部屋は1日以上きれいだったためしがない。
spill|I [spilled] coffee all over my shirt.|シャツ中にコーヒーをこぼした。
stain|This [stain] won't come out.|このしみが落ちない。
leak|There's a [leak] under the kitchen sink.|台所の流しの下で水が漏れている。
plug in|Can I [plug in] my phone here?|ここでスマホを充電(コンセントに差)してもいい?
charger|I forgot my [charger] at home.|充電器を家に忘れた。
signal|I can't get a [signal] in the subway.|地下鉄だと電波が入らない。
account|I forgot the password to my [account].|アカウントのパスワードを忘れた。
subscription|I'm going to cancel my gym [subscription].|ジムの定額会員をやめるつもり。
refund|Can I get a [refund] if it doesn't fit?|サイズが合わなかったら返金してもらえますか。
exchange|I'd like to [exchange] this for a smaller size.|これを小さいサイズに交換したいのですが。
installment|I'm paying for my laptop in [installments].|ノートパソコンを分割払いで買っている。
budget|We need to stick to our [budget] this month.|今月は予算を守らないと。
expense|Rent is my biggest [expense].|家賃が一番大きな出費だ。
bill|The electricity [bill] was really high this month.|今月は電気代の請求がすごく高かった。
rent|My [rent] goes up next year.|来年、家賃が上がる。
landlord|I called the [landlord] about the broken heater.|壊れたヒーターのことで大家に電話した。
lease|Our [lease] ends in March.|賃貸契約は3月で切れる。
utility|Are [utilities] included in the rent?|家賃に光熱費は含まれていますか。
insurance|Does your [insurance] cover dental work?|あなたの保険は歯の治療も対象?
tax|Is [tax] included in the price?|値段に税金は含まれていますか。
fee|There's a small [fee] for late payment.|支払いが遅れると少額の手数料がかかる。
fare|The train [fare] went up again.|電車の運賃がまた上がった。
crowded|The station is always [crowded] in the morning.|朝の駅はいつも混んでいる。
packed|The train was so [packed] I couldn't move.|電車がぎゅうぎゅうで動けなかった。
delay|There's a ten-minute [delay] on the Yamanote Line.|山手線が10分遅れている。
transfer|You need to [transfer] at Shinjuku.|新宿で乗り換える必要がある。
platform|The train leaves from [platform] 3.|電車は3番ホームから出る。
rush hour|I try to avoid [rush hour] if I can.|できるならラッシュアワーは避けるようにしている。
round trip|How much is a [round trip] ticket?|往復の切符はいくらですか。
one-way|I only need a [one-way] ticket.|片道の切符だけでいいです。
destination|Our final [destination] is Osaka.|最終目的地は大阪です。
detour|We took a [detour] because of the construction.|工事のせいで回り道をした。
shortcut|I know a [shortcut] through the park.|公園を抜ける近道を知っている。
traffic jam|We were stuck in a [traffic jam] for two hours.|2時間渋滞にはまっていた。
parking lot|I'll meet you in the [parking lot].|駐車場で会おう。
pedestrian|This street is only for [pedestrians] on Sundays.|この通りは日曜は歩行者専用だ。
intersection|Turn left at the next [intersection].|次の交差点を左に曲がって。
sidewalk|Please don't ride your bike on the [sidewalk].|歩道で自転車に乗らないでください。
nearby|Is there a convenience store [nearby]?|近くにコンビニはありますか。
neighborhood|It's a quiet [neighborhood] with lots of parks.|公園の多い静かな地域だ。
downtown|Let's grab dinner [downtown] tonight.|今夜は中心街で晩ご飯を食べよう。
suburb|We moved to the [suburbs] for more space.|広さを求めて郊外に引っ越した。
apartment|My [apartment] is small, but it's close to the station.|部屋は狭いけど駅に近い。
furniture|We need some new [furniture] for the living room.|居間に新しい家具がいくつか要る。
appliance|The new [appliances] use less electricity.|新しい家電は電気を食わない。
fridge|There's some juice in the [fridge].|冷蔵庫にジュースがあるよ。
microwave|Just heat it up in the [microwave].|電子レンジで温めるだけでいいよ。
sink|Just leave the dishes in the [sink].|お皿は流しに置いておいて。
faucet|The [faucet] in the bathroom keeps dripping.|洗面所の蛇口から水がずっと垂れている。
outlet|Is there an [outlet] near my seat?|席の近くにコンセントはありますか。
garbage|Can you take out the [garbage]?|ごみを出してくれる?
recycle|We [recycle] bottles and cans on Fridays.|金曜日に瓶と缶をリサイクルに出す。
ingredient|You only need four [ingredients] for this dish.|この料理は材料が4つだけでできる。
recipe|Can you send me the [recipe]?|そのレシピ送ってくれる?
flavor|Which ice cream [flavor] do you like best?|アイスは何味が一番好き?
spicy|Is this curry too [spicy] for you?|このカレー、辛すぎない?
bitter|This coffee is a little [bitter].|このコーヒーは少し苦い。
sour|These grapes are really [sour].|このぶどう、すごくすっぱい。
greasy|I don't feel like eating anything [greasy] today.|今日は脂っこいものは食べたくない。
bland|The soup is kind of [bland]. Add some salt.|スープの味がちょっと薄い。塩を足して。
raw|I can't eat [raw] fish.|生魚が食べられない。
frozen|I always keep some [frozen] vegetables at home.|冷凍野菜をいつも家に置いている。
expire|This milk [expired] two days ago.|この牛乳、2日前に期限が切れてる。
portion|The [portions] at that restaurant are huge.|あの店は一人前の量がすごく多い。
takeout|Let's just get [takeout] tonight.|今夜は持ち帰りにしよう。
order in|I'm too tired to cook. Let's [order in].|疲れて料理できない。出前を取ろう。
reservation|I made a [reservation] for seven o'clock.|7時に予約を入れた。
cuisine|I really love Thai [cuisine].|タイ料理が本当に好き。
craving|I have a [craving] for ramen right now.|今、無性にラーメンが食べたい。
starving|I skipped lunch, so I'm [starving].|昼を抜いたから、お腹ぺこぺこだ。
awake|I was [awake] until three last night.|昨夜は3時まで起きていた。
nap|I took a short [nap] after lunch.|昼ご飯のあと少し昼寝した。
alarm|I didn't hear my [alarm] this morning.|今朝は目覚ましが聞こえなかった。
oversleep|I [overslept] and missed the first train.|寝坊して始発に乗り遅れた。
stay up|I [stayed up] late watching a movie.|映画を見て夜更かしした。
jet lag|I still have [jet lag] from my trip.|旅行の時差ぼけがまだ残っている。
stretch|I always [stretch] before I go running.|走る前はいつもストレッチする。
sore|My legs are [sore] from yesterday's hike.|昨日のハイキングで脚が筋肉痛だ。
injury|He's out for a month with a knee [injury].|彼は膝のけがで1か月休む。
hurt|My back [hurts] when I sit too long.|長く座っていると腰が痛む。
sprain|I [sprained] my ankle playing soccer.|サッカーで足首をねんざした。
bruise|Where did you get that [bruise]?|そのあざ、どうしたの?
cough|I've had a [cough] for a week.|1週間せきが出ている。
sneeze|I can't stop [sneezing] this morning.|今朝はくしゃみが止まらない。
runny nose|I have a [runny nose] and a slight fever.|鼻水と微熱がある。
sore throat|I have a [sore throat], so I'll stay quiet.|のどが痛いから、静かにしておく。
allergy|I have a pollen [allergy], so spring is hard.|花粉症だから、春はつらい。
symptom|What are your [symptoms]?|どんな症状がありますか。
prescription|You'll need a [prescription] for this medicine.|この薬には処方箋が必要です。
pharmacy|Is there a [pharmacy] open late around here?|このあたりに遅くまで開いている薬局はある?
checkup|I have my annual [checkup] next week.|来週、年に一度の健康診断がある。
dentist|I have a [dentist] appointment at four.|4時に歯医者の予約がある。
recover|It took me a week to [recover] from the flu.|インフルエンザから回復するのに1週間かかった。
diet|I'm trying to eat a healthier [diet].|もっと健康的な食事をしようとしている。
weight|I've been watching my [weight] lately.|最近、体重に気をつけている。
gain weight|I [gained weight] over the holidays.|休みの間に太った。
lose weight|I want to [lose weight] before summer.|夏までにやせたい。
skin|This cream is good for dry [skin].|このクリームは乾燥肌に良い。
haircut|Did you get a [haircut]? It looks great.|髪切った? すごく似合ってる。
outfit|I love your [outfit] today.|今日の服、すごくいいね。
casual|The dress code is [casual] on Fridays.|金曜日は服装自由だ。
formal|Do I need to wear something [formal]?|改まった服を着ていく必要がある?
fit|These shoes don't [fit] me anymore.|この靴はもう合わない。
loose|These pants are a little [loose] around the waist.|このズボン、ウエストが少しゆるい。
tight|This jacket is too [tight] in the shoulders.|このジャケット、肩がきつすぎる。
brand-new|Is that a [brand-new] bike?|それ、新品の自転車?
second-hand|I bought this camera [second-hand].|このカメラは中古で買った。
bargain|This coat was a real [bargain].|このコートは本当にお買い得だった。
on sale|These shoes are [on sale] for half price.|この靴は半額セール中だ。
sold out|Sorry, that size is [sold out].|すみません、そのサイズは売り切れです。
in stock|Do you have this in [stock]?|これ、在庫ありますか。
afford|I can't [afford] a new car right now.|今は新しい車を買う余裕がない。
reasonable|The prices here are pretty [reasonable].|ここは値段がかなり手頃だ。
worth|That movie is [worth] seeing.|あの映画は見る価値がある。
waste|Don't [waste] your money on that.|そんなものにお金を無駄にしないで。
save up|I'm [saving up] for a trip to Europe.|ヨーロッパ旅行のために貯金している。
loan|We took out a [loan] to buy the house.|家を買うためにローンを組んだ。
debt|I finally paid off all my [debt].|やっと借金を全部返した。
earn|How much do you [earn] a month?|月にいくら稼いでるの?
income|Most of my [income] goes to rent.|収入のほとんどが家賃に消える。
raise|I'm going to ask my boss for a [raise].|上司に昇給をお願いするつもり。
overtime|I worked two hours of [overtime] yesterday.|昨日は2時間残業した。
shift|I'm working the night [shift] this week.|今週は夜勤だ。
day off|Tomorrow is my [day off].|明日は休みだ。
paid leave|I'm taking three days of [paid leave] next month.|来月、有給を3日取る。
sick day|I had to take a [sick day] yesterday.|昨日は病欠しなければならなかった。
remote|I work [remotely] twice a week.|週2回は在宅で働いている。
coworker|I had lunch with a [coworker] today.|今日は同僚と昼を食べた。
supervisor|I'll check with my [supervisor] first.|まず上司に確認します。
promotion|Congratulations on your [promotion]!|昇進おめでとう!
resign|She [resigned] to start her own business.|彼女は起業するために辞職した。
quit|I'm thinking about [quitting] my job.|仕事を辞めようか考えている。
hire|We're [hiring] two new people this spring.|この春、新しく2人雇う。
fire|He got [fired] for being late too often.|彼は遅刻が多すぎてクビになった。
apply for|I [applied for] a job at a hotel.|ホテルの仕事に応募した。
résumé|Please send your [résumé] by Friday.|金曜までに履歴書を送ってください。
experience|Do you have any [experience] in sales?|営業の経験はありますか。
responsibility|It's my [responsibility] to check the data.|データの確認は私の責任だ。
workload|My [workload] has doubled this month.|今月は仕事量が倍になった。
priority|Finishing this report is my top [priority].|この報告書を終えるのが最優先だ。
agenda|What's on the [agenda] for today's meeting?|今日の会議の議題は何?
minutes|Could you take the [minutes] today?|今日の議事録をお願いできる?
follow-up|I'll send a [follow-up] email after the meeting.|会議のあとに追ってメールを送ります。
feedback|Thanks for the [feedback]. It really helps.|意見をありがとう。本当に助かる。
proposal|We're working on a [proposal] for the client.|顧客向けの提案書を作っている。
estimate|Can you give me a rough [estimate]?|ざっくり見積もりをもらえますか。
invoice|I'll send you the [invoice] at the end of the month.|月末に請求書をお送りします。
contract|Please read the [contract] carefully before you sign.|署名の前に契約書をよく読んでください。
negotiate|We [negotiated] a better price.|交渉してもっと良い値段にしてもらった。
deal with|I'll [deal with] it first thing tomorrow.|明日の朝一番で対処します。
postpone|The meeting has been [postponed] until Friday.|会議は金曜日に延期された。
reschedule|Can we [reschedule] for next week?|来週に予定を変えられますか。
on time|The train was [on time] for once.|珍しく電車が時間どおりだった。
in advance|Please let me know [in advance].|前もって知らせてください。
behind schedule|The project is two weeks [behind schedule].|プロジェクトは予定より2週間遅れている。
ahead of|We finished [ahead of] schedule.|予定より早く終わった。
urgent|Sorry to bother you, but it's [urgent].|お邪魔してすみません、急ぎなんです。
due|The report is [due] tomorrow.|報告書の締め切りは明日だ。
brief|I'll keep this [brief].|手短に話します。
summary|Can you give me a quick [summary]?|簡単に要点をまとめてもらえる?
attach|I've [attached] the file to this email.|このメールにファイルを添付しました。
forward|Could you [forward] me that email?|そのメールを転送してもらえる?
reply all|Please don't hit [reply all] on this one.|このメールには全員に返信しないでね。
reminder|Just a quick [reminder] about tomorrow's meeting.|明日の会議について念のためお知らせです。
notification|I turned off all my [notifications].|通知を全部切った。
schedule|Let's [schedule] a call for next week.|来週に電話の予定を入れよう。
available|Are you [available] on Thursday afternoon?|木曜の午後は空いていますか。
productive|I had a really [productive] morning.|今朝は本当にはかどった。
efficient|This new system is much more [efficient].|この新しい仕組みのほうがずっと効率的だ。
distracted|I get [distracted] easily when I work from home.|在宅だとすぐ気が散る。
focus on|I need to [focus on] one thing at a time.|一度に一つのことに集中しないと。
procrastinate|I always [procrastinate] when I have a big task.|大きな仕事があるといつも先延ばしにしてしまう。
burn out|If you work like this, you'll [burn out].|こんな働き方をしていたら燃え尽きるよ。
stressed out|I've been really [stressed out] this week.|今週は本当にストレスがたまっている。
overwhelmed|I feel a little [overwhelmed] with all this work.|この仕事の量で少しいっぱいいっぱいだ。
motivated|I feel more [motivated] in the morning.|朝のほうがやる気が出る。
confident|I'm not very [confident] about my English.|自分の英語にあまり自信がない。
anxious|I always get [anxious] before a presentation.|発表の前はいつも不安になる。
annoyed|I was a little [annoyed] when he was late again.|彼がまた遅れて、少しいらっとした。
irritated|The noise is making me [irritated].|その音でいらいらしてくる。
jealous|I'm so [jealous]. I want to go to Hawaii too!|うらやましい。私もハワイに行きたい!
impressed|I was really [impressed] by her speech.|彼女のスピーチに本当に感心した。
moved|I was [moved] to tears by the ending.|結末に感動して泣いた。
touched|I was really [touched] by your letter.|あなたの手紙に本当に心を打たれた。
thrilled|We're [thrilled] about the baby.|赤ちゃんのことで大喜びしている。
satisfied|Are you [satisfied] with the result?|結果に満足している?
curious|I'm [curious] about what happened next.|そのあと何があったのか気になる。
homesick|I got a little [homesick] during my first month abroad.|海外での最初の1か月は少しホームシックになった。
nostalgic|This song makes me feel [nostalgic].|この歌を聞くと懐かしくなる。
mood|I'm in a good [mood] today.|今日は機嫌がいい。
temper|He loses his [temper] easily.|彼はすぐかっとなる。
personality|She has a great [personality].|彼女は性格がとてもいい。
outgoing|My sister is much more [outgoing] than me.|妹は私よりずっと社交的だ。
reserved|He seems [reserved] at first, but he's really funny.|最初は控えめに見えるけど、彼は本当におもしろい。
easygoing|My boss is pretty [easygoing].|上司はかなりおおらかだ。
stubborn|My dad is too [stubborn] to ask for directions.|父は頑固すぎて道を聞かない。
generous|It's very [generous] of you to pay for everyone.|みんなの分を払うなんて、気前がいいね。
considerate|Thanks for being so [considerate].|気をつかってくれてありがとう。
reliable|She's the most [reliable] person on our team.|彼女はチームで一番頼りになる。
honest|To be [honest], I didn't like the movie.|正直に言うと、その映画は好きじゃなかった。
polite|It's not [polite] to talk on the phone on the train.|電車で電話するのは礼儀正しくない。
rude|I didn't mean to be [rude].|失礼なことをするつもりはなかった。
selfish|That was a little [selfish] of me.|それは少し自分勝手だった。
mature|He's very [mature] for his age.|彼は年のわりにとても大人だ。
humble|She's really talented, but very [humble].|彼女はすごく才能があるのに、とても謙虚だ。
sensitive|He's [sensitive] about his weight.|彼は体重のことを気にしている。
hang out with|I'm going to [hang out with] some friends this weekend.|週末は友達と遊ぶ予定。
get along with|I [get along with] my coworkers pretty well.|同僚とはかなりうまくやっている。
date|They've been [dating] for two years.|二人は2年付き合っている。
break up|They [broke up] last month.|二人は先月別れた。
argue|My kids [argue] about everything.|うちの子どもたちは何でも言い争う。
apologize|I [apologize] for the late reply.|返信が遅れて申し訳ありません。
forgive|I'll [forgive] you this time.|今回は許してあげる。
trust|I [trust] you completely.|あなたを全面的に信頼している。
rely on|You can always [rely on] me.|いつでも私を頼っていいよ。
favor|Can I ask you a [favor]?|ちょっとお願いがあるんだけど。
invite|Thanks for [inviting] me.|誘ってくれてありがとう。
host|We're [hosting] a party on Saturday.|土曜日にうちでパーティーを開く。
gathering|It's just a small family [gathering].|家族のちょっとした集まりだよ。
reunion|I'm going to my high school [reunion] next month.|来月、高校の同窓会に行く。
celebrate|Let's go out to [celebrate]!|お祝いに出かけよう!
anniversary|Today is our tenth wedding [anniversary].|今日は私たちの結婚10周年記念日だ。
congratulations|[Congratulations] on your new job!|新しい仕事、おめでとう!
condolences|Please accept my deepest [condolences].|心よりお悔やみ申し上げます。
funeral|I took a day off to go to my uncle's [funeral].|おじの葬式のために1日休んだ。
relative|We're visiting [relatives] over New Year's.|お正月は親戚の家を回る。
in-laws|I'm having dinner with my [in-laws] tonight.|今夜は義理の家族と夕食だ。
sibling|Do you have any [siblings]?|兄弟はいる?
toddler|Traveling with a [toddler] is exhausting.|小さい子連れの旅行はへとへとになる。
spare time|What do you do in your [spare time]?|空いた時間は何をしているの?
binge-watch|I [binge-watched] the whole series last weekend.|先週末、シリーズを全部一気見した。
episode|I fell asleep during the last [episode].|最終話の途中で寝てしまった。
series|Have you seen that new Korean [series]?|あの新しい韓国ドラマ見た?
spoiler|No [spoilers], please! I haven't seen it yet.|ネタバレはやめて! まだ見てないの。
recommend|Can you [recommend] a good restaurant around here?|このあたりでいいレストランを勧めてもらえる?
review|The movie got great [reviews].|その映画は評判がすごく良かった。
rating|The restaurant has a really high [rating].|そのレストランは評価がすごく高い。
trend|Short videos are a big [trend] right now.|今は短い動画が大流行している。
viral|Her video went [viral] overnight.|彼女の動画は一晩で拡散した。
scroll|I spend too much time [scrolling] on my phone.|スマホをスクロールして時間を使いすぎている。
sign up|I [signed up] for an online English class.|オンラインの英語クラスに申し込んだ。
crash|The app keeps [crashing].|そのアプリがしょっちゅう落ちる。
freeze|My computer [froze] in the middle of the meeting.|会議の途中でパソコンが固まった。
reboot|Try [rebooting] your phone.|スマホを再起動してみて。
backup|Do you have a [backup] of these files?|このファイルのバックアップはある?
weather forecast|The [weather forecast] says it'll rain tomorrow.|天気予報では明日は雨だ。
humid|It's so [humid] today. I'm sweating already.|今日はすごく蒸し暑い。もう汗が出てる。
chilly|It's a little [chilly], so bring a jacket.|少し肌寒いから上着を持って行って。
freezing|It's [freezing] outside!|外は凍えるほど寒い!
pouring|It's [pouring], so let's take a taxi.|どしゃ降りだから、タクシーで行こう。
typhoon|The trains stopped because of the [typhoon].|台風で電車が止まった。
earthquake|Did you feel the [earthquake] last night?|昨夜の地震、感じた?
heat wave|We're in the middle of a [heat wave].|今まさに猛暑の真っ只中だ。
sunscreen|Don't forget to put on [sunscreen].|日焼け止めを塗るのを忘れないで。
sightseeing|We went [sightseeing] in Kyoto.|京都を観光した。
souvenir|I bought some [souvenirs] for my coworkers.|同僚にお土産を買った。
itinerary|I'll send you our [itinerary] for the trip.|旅行の行程表を送るね。
check out|What time do we have to [check out]?|チェックアウトは何時までですか。
book|I [booked] a hotel near the station.|駅の近くにホテルを予約した。
cancel|My flight was [canceled] because of the snow.|雪で飛行機が欠航になった。
upgrade|They [upgraded] us to a bigger room for free.|無料でもっと広い部屋に変えてくれた。
aisle seat|Could I have an [aisle seat], please?|通路側の席にしてもらえますか。
window seat|I always ask for a [window seat].|いつも窓側の席を頼む。
boarding pass|Please have your [boarding pass] ready.|搭乗券をご用意ください。
customs|It took an hour to get through [customs].|税関を通るのに1時間かかった。
currency|What [currency] do they use in Thailand?|タイではどの通貨を使うの?
crowd|I don't like big [crowds].|ひどい人混みは苦手だ。
line|We waited in [line] for forty minutes.|40分も列に並んだ。
queue|There was a long [queue] at the ticket machine.|券売機に長い列ができていた。
lost and found|I'll check the [lost and found] for my umbrella.|傘がないか遺失物取扱所で聞いてみる。
emergency|In an [emergency], call 119.|緊急の時は119番に電話して。
get over|It took me a long time to [get over] the breakup.|失恋を乗り越えるのに長い時間がかかった。
get together|Let's [get together] sometime next week.|来週どこかで集まろう。
get rid of|I need to [get rid of] some old clothes.|古い服をいくつか処分しないと。
take off|I'm going to [take] a few days [off] next month.|来月、数日休みを取るつもり。
take over|Can you [take over] while I'm on vacation?|休暇の間、引き継いでもらえる?
take out|Can you [take out] the trash?|ごみを出してくれる?
put away|Please [put away] your toys before dinner.|夕食の前におもちゃを片づけてね。
put up with|I can't [put up with] this noise anymore.|この騒音にはもう我慢できない。
set up|Can you help me [set up] my new phone?|新しいスマホの設定を手伝ってくれる?
set off|We [set off] early to avoid traffic.|渋滞を避けるために早く出発した。
come across|I [came across] an old photo of us.|私たちの昔の写真をたまたま見つけた。
come over|Do you want to [come over] for dinner?|うちに夕飯を食べに来ない?
go over|Let's [go over] the plan one more time.|計画をもう一度見直そう。
go through|She's [going through] a hard time right now.|彼女は今、大変な時期を過ごしている。
go on|What's [going on]?|どうしたの?(何が起きてるの?)
carry on|Sorry for interrupting. Please [carry on].|話の腰を折ってごめん。続けて。
fill in|Can you [fill in] for me tomorrow?|明日、私の代わりに入ってもらえる?
fill out|Please [fill out] this form.|この用紙に記入してください。
hand in|I have to [hand in] the report by Friday.|金曜までに報告書を提出しないといけない。
drop by|Feel free to [drop by] anytime.|いつでも気軽に寄ってね。
drop off|I'll [drop] you [off] at the station.|駅で降ろしてあげるよ。
pick out|She helped me [pick out] a gift for my mom.|母へのプレゼントを選ぶのを彼女が手伝ってくれた。
point out|Thanks for [pointing out] my mistake.|間違いを指摘してくれてありがとう。
sort out|Don't worry. We'll [sort] it [out].|心配しないで。なんとかするから。
work on|I'm [working on] my pronunciation.|発音を練習している(取り組んでいる)。
think over|Let me [think] it [over] and get back to you.|よく考えてから返事します。
bring up|I didn't want to [bring up] money at dinner.|夕食の席でお金の話は持ち出したくなかった。
call back|Can I [call] you [back] in five minutes?|5分後に折り返してもいい?
call off|The game was [called off] because of the rain.|試合は雨で中止になった。
cut down on|I'm trying to [cut down on] sugar.|砂糖を減らそうとしている。
end up|We [ended up] staying out until midnight.|結局、夜中まで外にいることになった。
dress up|Do we need to [dress up] for the party?|パーティーにはおしゃれしていく必要がある?
use up|We've [used up] all the milk.|牛乳を全部使い切った。
run into|I [ran into] my old teacher at the station.|駅で昔の先生にばったり会った。
look into|I'll [look into] it and let you know.|調べてお知らせします。
look up to|I've always [looked up to] my older brother.|ずっと兄を尊敬してきた。
look down on|Don't [look down on] people who are still learning.|まだ勉強中の人を見下さないで。
turn down|I had to [turn down] the job offer.|その仕事の誘いを断らなければならなかった。
turn up|He [turned up] an hour late.|彼は1時間遅れて現れた。
show off|He's always [showing off] his new car.|彼はいつも新しい車を見せびらかしている。
calm down|[Calm down]. It's not a big deal.|落ち着いて。大したことじゃないよ。
cheer up|[Cheer up]! You'll do better next time.|元気出して! 次はもっとうまくいくよ。
speak up|Could you [speak up] a little? I can't hear you.|もう少し大きな声で話してもらえますか。聞こえなくて。
keep up with|It's hard to [keep up with] all the news.|ニュースを全部追いかけるのは大変だ。
fall behind|I [fell behind] in class when I was sick.|病気の時に授業に遅れをとった。
back up|Always [back up] your files.|ファイルは必ずバックアップを取って。
break down|My car [broke down] on the highway.|高速道路で車が故障した。
pass out|He almost [passed out] from the heat.|彼は暑さで気を失いかけた。
stand out|Your idea really [stood out] in the meeting.|会議ではあなたのアイデアが際立っていた。
wear out|These shoes are starting to [wear out].|この靴はすり減ってきた。
I'm into ~|[I'm into] Korean dramas these days.|最近、韓国ドラマにはまっている。
I'm not sure.|[I'm not sure.] Let me check.|よくわからない。確認させて。
It depends.|"Do you work late?" "[It depends.]"|「残業するの?」「日によるね。」
That makes sense.|Oh, [that makes sense] now. Thanks.|ああ、それで納得。ありがとう。
I see what you mean.|[I see what you mean], but I still disagree.|言いたいことはわかるけど、やっぱり反対だな。
Could you say that again?|Sorry, [could you say that again]?|すみません、もう一度言ってもらえますか。
What do you mean by ~?|[What do you mean by] "soon"?|「すぐ」ってどういう意味?
How do you say ~ in English?|[How do you say] "otsukaresama" [in English]?|「お疲れさま」は英語で何て言うの?
Let me think.|Hmm, [let me think] about that.|うーん、ちょっと考えさせて。
Do you want me to ~?|[Do you want me to] pick you up?|迎えに行こうか?
Can I ask you something?|[Can I ask you something?] It's kind of personal.|ちょっと聞いてもいい? 少し個人的なことなんだけど。
I was wondering if ~|[I was wondering if] you could help me with this.|これを手伝ってもらえないかなと思いまして。
It's up to you.|We can eat anywhere. [It's up to you.]|どこで食べてもいいよ。君に任せる。
I'm looking forward to ~|[I'm looking forward to] seeing you.|会えるのを楽しみにしてる。
I'm used to ~ing|[I'm used to] waking up early.|早起きには慣れている。
I used to ~|[I used to] play the piano when I was a kid.|子どもの頃はよくピアノを弾いていた。
I'm about to ~|[I'm about to] leave. Can I call you later?|今ちょうど出るところ。あとで電話していい?
I'd rather ~|[I'd rather] stay home tonight.|今夜はむしろ家にいたい。
I feel like ~ing|[I feel like] eating something sweet.|何か甘いものが食べたい気分。
It's worth ~ing|[It's worth] visiting if you have time.|時間があるなら行く価値はあるよ。
It takes ~ to …|[It takes] about twenty minutes [to] walk there.|そこまで歩いて20分くらいかかる。
What I mean is ~|[What I mean is], we need more time.|つまり、もっと時間が必要だってこと。
The thing is, ~|[The thing is], I don't have enough money.|実はね、お金が足りないんだ。
To be honest, ~|[To be honest], I'm a little tired.|正直、ちょっと疲れてる。
In my opinion, ~|[In my opinion], it's too expensive.|私の意見では、高すぎると思う。
On the other hand, ~|It's cheap. [On the other hand], it's far from the station.|安い。その一方で、駅から遠い。
As far as I know, ~|[As far as I know], the shop is closed on Mondays.|私の知る限り、その店は月曜休みだよ。
It seems like ~|[It seems like] everyone is busy today.|今日はみんな忙しいみたいだね。
I'm afraid ~|[I'm afraid] I can't make it tonight.|残念ながら今夜は行けそうにない。
I'm glad to hear that.|You feel better? [I'm glad to hear that.]|よくなった? それは良かった。
I have no idea.|"Where's the remote?" "[I have no idea.]"|「リモコンどこ?」「さっぱりわからない。」
It doesn't matter.|[It doesn't matter] who finishes first.|誰が先に終わっても関係ないよ。
Take your time.|No rush. [Take your time.]|急がないで。ゆっくりでいいよ。
Help yourself.|There's coffee in the kitchen. [Help yourself.]|台所にコーヒーがあるから、ご自由にどうぞ。
Is it okay if I ~?|[Is it okay if I] leave a little early today?|今日少し早く帰ってもいいですか。
Do you mind if I ~?|[Do you mind if I] open the window?|窓を開けてもかまいませんか。
Why don't we ~?|[Why don't we] take a break?|休憩しようよ。
How was your ~?|[How was your] weekend?|週末はどうだった?
What are you up to?|Hey, [what are you up to] this weekend?|ねえ、今週末は何するの?
I'm on my way.|[I'm on my way.] See you in ten minutes.|今向かってる。10分後にね。
I'll get back to you.|Let me check my schedule, and [I'll get back to you].|予定を確認して、また連絡します。
Let me know if ~|[Let me know if] you need anything.|何か必要だったら言ってね。
Keep in touch.|It was great seeing you. [Keep in touch]!|会えてよかった。連絡取り合おうね!
It was nice talking to you.|Well, I have to go. [It was nice talking to you.]|そろそろ行かなきゃ。話せてよかったよ。
Have a good one.|Thanks! [Have a good one.]|ありがとう! よい一日を。
by the way|[By the way], did you see the news?|ところで、ニュース見た?
at least|It's raining, but [at least] it's not cold.|雨だけど、少なくとも寒くはない。
in fact|I'm not tired. [In fact], I feel great.|疲れてないよ。実際、すごく調子がいい。
after all|He came to the party [after all].|彼は結局パーティーに来た。
as soon as ~|Call me [as soon as] you get home.|家に着いたらすぐ電話して。
as long as ~|You can borrow it [as long as] you bring it back.|返してくれるなら借りていいよ。
even if ~|I'll go [even if] it rains.|たとえ雨でも行くよ。
so that ~|I left early [so that] I wouldn't be late.|遅れないように早く出た。
in order to ~|I study every morning [in order to] pass the test.|試験に受かるために毎朝勉強している。
be proud of ~|I'm really [proud of] you.|あなたのことを本当に誇りに思う。
be tired of ~|I'm [tired of] eating the same thing every day.|毎日同じものを食べるのにうんざりしている。
get used to ~|You'll [get used to] it soon.|すぐに慣れるよ。
look forward to ~|We [look forward to] hearing from you.|お返事をお待ちしております。
find out ~|I just [found out] that she's moving.|彼女が引っ越すって今知った。
figure out ~|I can't [figure out] how to use this app.|このアプリの使い方がわからない。
come up with ~|She [came up with] a great idea.|彼女がすごくいいアイデアを思いついた。
run out of ~|We've [run out of] coffee.|コーヒーを切らしちゃった。
put off ~|Stop [putting off] your homework.|宿題を後回しにするのはやめなさい。
show up|Only five people [showed up] to the meeting.|会議に来たのは5人だけだった。
catch up|Let's get coffee and [catch up].|お茶でもして近況を話そうよ。
make sense|Does that [make sense]?|わかります?(筋が通ってる?)
make a decision|I need to [make a decision] by tomorrow.|明日までに決めないといけない。
take a look|Can you [take a look] at this?|これ、ちょっと見てもらえる?
achieve|You can [achieve] anything if you keep going.|続ければ何だって達成できる。
affect|Lack of sleep really [affects] my mood.|睡眠不足は本当に気分に影響する。
allow|Pets aren't [allowed] in this apartment.|このマンションはペット禁止だ。
apply|The discount only [applies] to members.|割引は会員にだけ適用される。
appreciate|I really [appreciate] your help.|手伝ってくれて本当に感謝してる。
approach|Let's try a different [approach].|違うやり方を試してみよう。
assume|I [assumed] you already knew.|もう知ってるものだと思い込んでた。
attend|I can't [attend] the meeting tomorrow.|明日の会議には出席できない。
avoid|I try to [avoid] eating late at night.|夜遅くに食べるのは避けるようにしている。
belong|Does this umbrella [belong] to you?|この傘、あなたの?
consider|Have you ever [considered] living abroad?|海外に住むことを考えたことはある?
contain|Does this [contain] any nuts?|これにナッツは入っていますか。
contribute|Everyone [contributed] a little money for the gift.|プレゼントのためにみんなが少しずつお金を出した。
convince|She [convinced] me to try yoga.|彼女に説得されてヨガを始めた。
deal|It's no big [deal].|大したことないよ。
deserve|You [deserve] a break.|あなたは休むべきだよ(休みに値する)。
determine|The weather will [determine] our plans.|天気次第で予定が決まる。
encourage|My teacher [encouraged] me to keep studying.|先生が勉強を続けるよう励ましてくれた。
expect|I didn't [expect] so many people to come.|こんなに大勢来るとは思っていなかった。
express|It's hard to [express] my feelings in English.|英語で気持ちを表すのは難しい。
focus|I can't [focus] when it's noisy.|うるさいと集中できない。
handle|Don't worry. I can [handle] it.|心配しないで。自分でなんとかできる。
identify|Can you [identify] the problem?|問題がどこか特定できる?
include|Breakfast is [included] in the price.|朝食は料金に含まれている。
indicate|The sign [indicates] the way to the exit.|その標識が出口への道を示している。
involve|The job [involves] a lot of traveling.|その仕事は出張が多い。
manage|I [managed] to catch the last train.|なんとか終電に間に合った。
mention|Did she [mention] what time she'd be back?|彼女、何時に戻るか言ってた?
notice|Did you [notice] anything different about me?|私のどこか変わったの、気づいた?
obtain|You need to [obtain] a visa before you go.|行く前にビザを取得する必要がある。
offer|He [offered] to drive me home.|彼が家まで車で送ると申し出てくれた。
own|I don't [own] a car.|車は持っていない。
perform|The band [performed] for two hours.|バンドは2時間演奏した。
prefer|I [prefer] tea to coffee.|コーヒーより紅茶のほうが好き。
prevent|Washing your hands helps [prevent] colds.|手を洗うと風邪の予防になる。
produce|This area [produces] a lot of rice.|この地域は米をたくさん生産している。
provide|The hotel [provides] free Wi-Fi.|そのホテルは無料のWi-Fiを提供している。
recognize|I didn't [recognize] you with short hair!|髪が短くて誰だかわからなかった!
refuse|He [refused] to say sorry.|彼は謝るのを拒んだ。
regret|I [regret] not studying harder in school.|学生の時にもっと勉強しなかったのを後悔している。
rely|I [rely] on my phone too much.|スマホに頼りすぎている。
remain|Please [remain] seated until the plane stops.|飛行機が止まるまでお座りのままでお待ちください。
replace|I need to [replace] the battery.|電池を交換しないと。
require|This job [requires] a lot of patience.|この仕事にはかなりの忍耐が必要だ。
search|I [searched] everywhere for my keys.|鍵をあちこち探した。
seem|You [seem] tired today.|今日は疲れてるみたいだね。
suffer|Many people [suffer] from back pain.|多くの人が腰痛に苦しんでいる。
suppose|I [suppose] you're right.|まあ、あなたの言う通りだと思う。
treat|Dinner's on me. My [treat].|夕食はおごるよ。私のおごり。
complain|He's always [complaining] about his job.|彼はいつも仕事の文句を言っている。
admit|I [admit] it was my fault.|私のせいだったと認めます。
deny|He [denied] eating the last piece of cake.|彼は最後のケーキを食べたことを否定した。
doubt|I [doubt] he'll come on time.|彼が時間通りに来るとは思えない。
hate|I [hate] waiting in line.|列に並んで待つのが大嫌い。
mind|Would you [mind] closing the door?|ドアを閉めていただけますか。
bother|Sorry to [bother] you, but do you have a minute?|お邪魔してすみません、少しお時間ありますか。
fix|Can you [fix] my bike?|自転車を直してもらえる?
order|Are you ready to [order]?|ご注文はお決まりですか。
deliver|Can you [deliver] it by Friday?|金曜までに届けてもらえますか。
charge|How much do they [charge] for delivery?|配送料はいくら取られるの?
contact|Feel free to [contact] me anytime.|いつでも気軽に連絡してください。
confirm|I'm calling to [confirm] my reservation.|予約の確認のためにお電話しました。
reply|Sorry for the late [reply].|返信が遅くなってごめんなさい。
ability|She has the [ability] to stay calm under pressure.|彼女はプレッシャーの中でも落ち着いていられる。
advantage|Living near the station is a big [advantage].|駅の近くに住むのは大きな利点だ。
advice|Can I give you some [advice]?|ちょっとアドバイスしてもいい?
amount|That's a huge [amount] of money.|それはものすごい金額だ。
attention|Please pay [attention] to the safety rules.|安全のきまりに注意してください。
attitude|I like her positive [attitude].|彼女の前向きな態度が好き。
background|What's your educational [background]?|あなたの学歴は?
balance|It's hard to find a good work-life [balance].|仕事と生活の良い両立を見つけるのは難しい。
behavior|I'm sorry about my [behavior] last night.|昨夜のふるまいはごめんなさい。
benefit|One [benefit] of working from home is no commute.|在宅勤務の利点の一つは通勤がないことだ。
career|She wants a [career] in design.|彼女はデザインの仕事に就きたい。
cause|What [caused] the accident?|事故の原因は何だったの?
condition|The car is in good [condition].|その車は状態が良い。
conversation|We had a long [conversation] about the future.|将来について長く話し合った。
cost|How much does it [cost]?|それはいくらかかるの?
decision|It was a tough [decision].|難しい決断だった。
detail|I'll explain the [details] later.|詳しいことはあとで説明する。
difference|Can you tell the [difference]?|違いがわかる?
direction|I think we're going in the wrong [direction].|逆方向に進んでる気がする。
effect|The medicine had no [effect].|薬は全然効かなかった。
effort|Thanks for all your [effort].|いろいろ頑張ってくれてありがとう。
emotion|He doesn't show his [emotions] much.|彼はあまり感情を表に出さない。
expert|I'm not an [expert], but I think it's broken.|専門家じゃないけど、壊れてると思う。
fact|In [fact], I've never been there.|実は、そこに行ったことがないんだ。
factor|Price is an important [factor] for me.|私には値段が大事な要素だ。
feature|This phone has a lot of useful [features].|このスマホには便利な機能がたくさんある。
habit|Reading before bed is a good [habit].|寝る前の読書は良い習慣だ。
impact|The new rule had a big [impact] on us.|新しいきまりは私たちに大きな影響を与えた。
issue|We had an [issue] with the delivery.|配送で問題があった。
knowledge|He has a lot of [knowledge] about wine.|彼はワインにとても詳しい。
matter|What's the [matter]? You look upset.|どうしたの? 動揺してるみたいだけど。
method|What's your [method] for remembering new words?|新しい単語を覚えるあなたの方法は?
opinion|What's your [opinion] on this?|これについてどう思う?
opportunity|This is a great [opportunity] to practice English.|英語を練習する絶好の機会だ。
patient|Thanks for being so [patient] with me.|辛抱強く付き合ってくれてありがとう。
period|It was a difficult [period] in my life.|人生の中でつらい時期だった。
point|That's a good [point].|それはいい指摘だね。
policy|The store has a no-return [policy].|その店は返品不可の方針だ。
pressure|There's a lot of [pressure] at work right now.|今、職場のプレッシャーがすごい。
process|Applying for a visa is a long [process].|ビザの申請は長い手続きだ。
purpose|What's the [purpose] of your visit?|訪問の目的は何ですか。
quality|The [quality] is good for the price.|値段のわりに品質が良い。
quantity|I care more about quality than [quantity].|量より質を大事にしている。
range|They sell a wide [range] of products.|幅広い商品を売っている。
rate|What's the exchange [rate] today?|今日の為替レートはいくら?
reaction|What was his [reaction] when you told him?|伝えた時の彼の反応はどうだった?
research|I did some [research] before buying it.|買う前に少し調べた。
resource|This website is a great [resource] for learners.|このサイトは学習者にとって良い情報源だ。
result|I'm happy with the [results].|結果に満足している。
risk|It's not worth the [risk].|そのリスクを冒す価値はない。
role|She plays an important [role] on the team.|彼女はチームで大事な役割を果たしている。
rule|Those are the [rules].|それがきまりだから。
salary|The [salary] is good, but the hours are long.|給料はいいけど、労働時間が長い。
situation|It's a difficult [situation].|難しい状況だ。
solution|There's no easy [solution].|簡単な解決策はない。
source|What's the [source] of this information?|この情報の出どころは?
subject|Let's change the [subject].|話題を変えよう。
success|The party was a big [success].|パーティーは大成功だった。
task|I have a lot of small [tasks] to finish today.|今日は終わらせる細かい作業がたくさんある。
value|I [value] your opinion.|あなたの意見を大切に思っている。
view|The room has a great [view] of the ocean.|その部屋からは海がよく見える。
appointment|I have a doctor's [appointment] at ten.|10時に病院の予約がある。
deadline|The [deadline] is next Monday.|締め切りは来週の月曜だ。
document|Please sign this [document].|この書類に署名してください。
client|I'm meeting a [client] this afternoon.|今日の午後、顧客と会う。
colleague|One of my [colleagues] is from Canada.|同僚の一人はカナダ出身だ。
department|Which [department] do you work in?|どの部署で働いているの?
receipt|Can I have a [receipt], please?|領収書をもらえますか。
luggage|How much [luggage] can I bring?|荷物はどれくらい持ち込めますか。
flight|My [flight] was delayed for three hours.|飛行機が3時間遅れた。
change|Here's your [change].|おつりです。
traffic|Sorry I'm late. The [traffic] was terrible.|遅れてごめん。道がひどく混んでて。
accident|There was an [accident] on the highway.|高速道路で事故があった。
appetite|I don't have much of an [appetite] today.|今日はあまり食欲がない。
basic|I can only speak [basic] Spanish.|スペイン語は基本しか話せない。
certain|Are you [certain] about that?|それは確かなの?
common|It's a [common] mistake.|よくある間違いだよ。
comfortable|These shoes are really [comfortable].|この靴は本当に履き心地がいい。
complete|Please [complete] the form by Friday.|金曜までに書類を仕上げてください。
convenient|Is three o'clock [convenient] for you?|3時はご都合よろしいですか。
current|What's your [current] address?|現住所はどこですか。
essential|Water is [essential] on a hike.|ハイキングに水は欠かせない。
exact|I don't remember the [exact] date.|正確な日付は覚えていない。
familiar|His face looks [familiar].|彼の顔、見覚えがある。
fair|That's not [fair]!|それはずるい(公平じゃない)!
flexible|My working hours are pretty [flexible].|勤務時間はかなり融通がきく。
general|In [general], people here are very friendly.|一般的に、ここの人たちはとても親切だ。
huge|They live in a [huge] house.|彼らはものすごく大きな家に住んでいる。
likely|It's [likely] to rain this afternoon.|午後は雨になりそうだ。
major|There was a [major] problem with the system.|システムに大きな問題があった。
minor|It's just a [minor] change.|ちょっとした変更だよ。
obvious|The answer seems [obvious] now.|今となっては答えは明らかに思える。
original|Is this the [original] or a copy?|これは原本? それともコピー?
particular|Is there anything in [particular] you want to eat?|特に食べたいものはある?
personal|Can I ask you a [personal] question?|個人的なことを聞いてもいい?
physical|My job is pretty [physical].|私の仕事はかなり体を使う。
practical|That's not a very [practical] idea.|それはあまり現実的な考えじゃない。
previous|My [previous] job was in sales.|前の仕事は営業だった。
private|This is a [private] conversation.|これは内輪の話だよ。
recent|In [recent] years, prices have gone up a lot.|ここ数年で物価がかなり上がった。
regular|I'm a [regular] at that cafe.|あのカフェの常連だ。
responsible|Who's [responsible] for this project?|このプロジェクトの責任者は誰?
serious|Are you [serious]?|本気で言ってるの?
similar|We have [similar] tastes in music.|私たちは音楽の好みが似ている。
specific|Can you be more [specific]?|もう少し具体的に言ってもらえる?
terrible|I have a [terrible] headache.|ひどい頭痛がする。
typical|It's a [typical] Japanese breakfast.|典型的な日本の朝ご飯だ。
various|There are [various] ways to learn English.|英語を学ぶ方法はいろいろある。
awkward|There was an [awkward] silence.|気まずい沈黙があった。
confused|I'm a little [confused]. Can you explain again?|ちょっと混乱してる。もう一度説明してくれる?
disappointed|I was [disappointed] with the ending.|結末にがっかりした。
embarrassed|I was so [embarrassed] when I fell.|転んだ時、すごく恥ずかしかった。
frustrated|I get [frustrated] when I can't say what I mean.|言いたいことが言えないとイライラする。
grateful|I'm really [grateful] for your support.|支えてくれて本当に感謝している。
relieved|I was [relieved] to hear you got home safely.|無事に帰れたと聞いてほっとした。
upset|She was [upset] that nobody called her.|誰も電話しなかったので彼女は動揺していた。
exhausted|I'm [exhausted] after that long day.|長い一日でくたくただ。
according|[According] to the news, the trains are running late.|ニュースによると、電車が遅れているらしい。
anyway|[Anyway], let's talk about something else.|とにかく、別の話をしよう。
apparently|[Apparently], the shop closed last month.|どうやら、その店は先月閉店したらしい。
basically|[Basically], we need more people.|要するに、人手が足りない。
definitely|I'll [definitely] be there.|絶対に行くよ。
eventually|He [eventually] found a job he liked.|彼は最終的に気に入った仕事を見つけた。
exactly|[Exactly]! That's what I meant.|その通り! そういう意味だった。
generally|I [generally] go to bed around eleven.|だいたい11時ごろ寝る。
honestly|[Honestly], I don't know what to do.|正直、どうしたらいいかわからない。
immediately|Please call me [immediately] if anything happens.|何かあったらすぐ電話してください。
lately|I've been really busy [lately].|最近すごく忙しい。
nearly|I [nearly] missed the train.|もう少しで電車に乗り遅れるところだった。
otherwise|Hurry up, [otherwise] we'll be late.|急いで、さもないと遅れるよ。
perhaps|[Perhaps] we should ask someone.|誰かに聞いたほうがいいかもね。
quite|The test was [quite] difficult.|テストはかなり難しかった。
rather|It's [rather] cold today.|今日はやや寒い。
recently|I [recently] started learning English again.|最近また英語を学び始めた。
seriously|[Seriously]? You've never seen it?|本当に? 一度も見たことないの?
totally|I [totally] forgot about the meeting.|会議のことを完全に忘れてた。
therefore|It's raining. [Therefore], the event is canceled.|雨が降っている。したがって、行事は中止だ。
whether|I'm not sure [whether] I can come.|行けるかどうかわからない。
despite|We went out [despite] the rain.|雨にもかかわらず出かけた。
describe|Can you [describe] what he looks like?|彼の見た目を説明してもらえる?
protect|Wear a hat to [protect] yourself from the sun.|日差しから身を守るために帽子をかぶって。
solve|We [solved] the problem together.|一緒に問題を解決した。
improve|My English has [improved] a lot this year.|今年、英語がかなり上達した。
increase|The price of rice has [increased] again.|お米の値段がまた上がった。
reduce|I'm trying to [reduce] my screen time.|スマホを見る時間を減らそうとしている。
compare|Don't [compare] yourself to others.|自分を他人と比べないで。
realize|I didn't [realize] it was so late.|こんなに遅い時間だと気づかなかった。
imagine|I can't [imagine] living without my phone.|スマホなしの生活なんて想像できない。
suggest|I [suggest] we leave a little earlier.|少し早めに出ることを提案するよ。
support|My family has always [supported] me.|家族はいつも私を支えてくれた。
respect|I really [respect] her for being so honest.|彼女の正直さを本当に尊敬している。
promise|I [promise] I won't be late again.|もう遅れないって約束する。
environment|I want to work in a friendly [environment].|雰囲気の良い環境で働きたい。
society|Our [society] is getting older.|私たちの社会は高齢化している。
community|The [community] is very close here.|ここは地域のつながりがとても強い。
government|The [government] announced new rules today.|今日、政府が新しいきまりを発表した。
relationship|I have a good [relationship] with my boss.|上司とは良い関係だ。
necessary|Is it [necessary] to bring my passport?|パスポートを持っていく必要がある?
whole|I spent the [whole] day cleaning.|丸一日掃除をして過ごした。
several|I've been there [several] times.|そこには何度か行ったことがある。
especially|I love fruit, [especially] strawberries.|果物が好き、特にいちご。
actually|[Actually], I've changed my mind.|実は、気が変わったんだ。
suddenly|[Suddenly], the lights went out.|突然、電気が消えた。
probably|I'll [probably] be a little late.|たぶん少し遅れる。
however|It was expensive. [However], it was worth it.|高かった。でも、それだけの価値はあった。
instead|Let's take the bus [instead].|代わりにバスで行こう。
though|It's a good idea. It's risky [though].|いい考えだね。リスクはあるけど。
although|[Although] it was raining, we went for a walk.|雨が降っていたけれど、散歩に出かけた。
unless|I'll be there at six [unless] the train is late.|電車が遅れない限り、6時には着く。
toward|He walked [toward] the station.|彼は駅のほうへ歩いていった。
`;
