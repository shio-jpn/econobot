/* 瞬間英作文の例文(日本語を見て2〜3秒で英語を口に出す)
   中学の文法を「1つの型ずつ」→「型を混ぜて」の順に、反射で言えるまで繰り返す。
   1行 = 「型の番号|日本語|英語」。同じ型に複数の正解がある時は英語を / で区切る(採点は最初の文を基準に似ているかを見る)。 */
window.GRAMMAR = [
  { id: 1,  name: 'be動詞（〜です）' },
  { id: 2,  name: '一般動詞の現在' },
  { id: 3,  name: '否定・疑問' },
  { id: 4,  name: '過去形' },
  { id: 5,  name: '進行形' },
  { id: 6,  name: '未来（will / be going to）' },
  { id: 7,  name: '助動詞（can / should / must / may）' },
  { id: 8,  name: '疑問詞（what / where / how …）' },
  { id: 9,  name: '不定詞（to 〜）' },
  { id: 10, name: '動名詞（〜ing）' },
  { id: 11, name: '比較' },
  { id: 12, name: '受け身' },
  { id: 13, name: '現在完了' },
  { id: 14, name: '関係代名詞・後ろから説明' },
  { id: 15, name: '接続詞（when / if / because）' },
  { id: 16, name: '仮定法・丁寧なお願い' }
];

window.SENTENCE_RAW = `
1|私は会社員です。|I'm an office worker.
1|彼女は今とても忙しい。|She's very busy now.
1|この本はおもしろい。|This book is interesting.
1|私たちは同じチームです。|We're on the same team.
1|駅はここから近いですか。|Is the station near here?
1|昨日は寒かった。|It was cold yesterday.
1|私は英語が得意ではありません。|I'm not good at English.
2|私は毎朝コーヒーを飲みます。|I drink coffee every morning.
2|彼は東京に住んでいます。|He lives in Tokyo.
2|私はたいてい7時に起きます。|I usually get up at seven.
2|姉は週末に料理をします。|My sister cooks on weekends.
2|私は電車で通勤しています。|I go to work by train.
2|彼女は3か国語を話します。|She speaks three languages.
3|私は肉を食べません。|I don't eat meat.
3|彼はテレビを見ません。|He doesn't watch TV.
3|あなたは犬を飼っていますか。|Do you have a dog?
3|彼女は車を運転しますか。|Does she drive a car?
3|私はそれを知りませんでした。|I didn't know that.
3|昨夜はよく眠れましたか。|Did you sleep well last night?
4|私は昨日友達に会いました。|I met a friend yesterday.
4|私たちは先月京都に行きました。|We went to Kyoto last month.
4|彼は傘を忘れました。|He forgot his umbrella.
4|私は3年前にこの仕事を始めました。|I started this job three years ago.
4|映画はとてもよかった。|The movie was really good.
4|彼女は何も言わなかった。|She didn't say anything.
5|私は今昼ご飯を食べています。|I'm eating lunch now.
5|彼は電話で話しています。|He's talking on the phone.
5|雨が降っています。|It's raining.
5|そのとき私はシャワーを浴びていました。|I was taking a shower then.
5|あなたは何をしているの?|What are you doing?
6|明日は雨が降るでしょう。|It will rain tomorrow.
6|私は来年カナダに行くつもりです。|I'm going to go to Canada next year.
6|後で電話するね。|I'll call you later.
6|今夜は何をする予定ですか。|What are you going to do tonight?
6|私はそれを手伝います。|I'll help you with that.
7|私は少し英語が話せます。|I can speak a little English.
7|窓を開けてもいいですか。|Can I open the window? / May I open the window?
7|あなたは少し休んだほうがいい。|You should take a break.
7|私はもう行かなければなりません。|I have to go now. / I must go now.
7|手伝ってもらえますか。|Can you help me? / Could you help me?
7|心配しなくていいよ。|You don't have to worry.
8|お名前は何ですか。|What's your name?
8|どこに住んでいますか。|Where do you live?
8|週末はどうでしたか。|How was your weekend?
8|駅までどのくらいかかりますか。|How long does it take to get to the station?
8|なぜ英語を勉強しているのですか。|Why are you studying English?
8|どちらがあなたのかばんですか。|Which is your bag?
8|これはいくらですか。|How much is this?
9|私は海外で働きたい。|I want to work abroad.
9|彼は医者になるために勉強しています。|He's studying to become a doctor.
9|何か飲み物がほしい。|I want something to drink.
9|英語を話すのは楽しい。|It's fun to speak English.
9|私は何を言えばいいかわからなかった。|I didn't know what to say.
9|彼女に電話するように頼んだ。|I asked her to call me.
10|私は映画を見るのが好きです。|I like watching movies.
10|彼はタバコをやめた。|He stopped smoking.
10|私は料理をするのが得意です。|I'm good at cooking.
10|英語を話すことは難しくない。|Speaking English isn't difficult.
10|手伝ってくれてありがとう。|Thank you for helping me.
10|あなたに会うのを楽しみにしています。|I'm looking forward to seeing you.
11|彼は私より背が高い。|He's taller than me.
11|これはこの店で一番安いシャツです。|This is the cheapest shirt in this store.
11|英語は数学より簡単だ。|English is easier than math.
11|私は夏より冬が好きです。|I like winter better than summer.
11|この部屋はあの部屋と同じくらい広い。|This room is as big as that one.
11|できるだけ早く来てください。|Please come as soon as possible.
12|この本は多くの人に読まれています。|This book is read by many people.
12|英語は世界中で話されています。|English is spoken all over the world.
12|その寺は400年前に建てられた。|The temple was built 400 years ago.
12|私は彼のパーティーに招待された。|I was invited to his party.
12|会議は中止になった。|The meeting was canceled.
13|私はちょうど宿題を終えたところです。|I've just finished my homework.
13|私は一度もハワイに行ったことがない。|I've never been to Hawaii.
13|彼女は10年間ここに住んでいる。|She has lived here for ten years.
13|寿司を食べたことはありますか。|Have you ever eaten sushi?
13|もう昼ご飯を食べましたか。|Have you had lunch yet?
13|私は朝からずっと英語を勉強している。|I've been studying English since this morning.
14|これは私が昨日買った本です。|This is the book I bought yesterday.
14|私には東京に住んでいる友達がいます。|I have a friend who lives in Tokyo.
14|あそこで走っている男性は私の父です。|The man running over there is my father.
14|これは日本で作られた車です。|This is a car made in Japan.
14|彼が言ったことは本当だった。|What he said was true.
14|私が生まれた町は小さい。|The town where I was born is small.
15|家に帰ったら電話して。|Call me when you get home.
15|もし明日晴れたら、海に行こう。|If it's sunny tomorrow, let's go to the beach.
15|疲れていたので早く寝た。|I went to bed early because I was tired.
15|若いころ、私はよく泳いだ。|When I was young, I often swam.
15|彼は忙しいけれど、毎日運動する。|He works out every day though he's busy.
15|私は彼が正しいと思う。|I think he's right.
16|もし時間があれば、手伝うのに。|If I had time, I would help you.
16|英語がもっと上手に話せたらなあ。|I wish I could speak English better.
16|もし私があなたなら、そうはしない。|If I were you, I wouldn't do that.
16|窓を開けていただけませんか。|Would you mind opening the window?
16|もう一度言っていただけますか。|Could you say that again?
16|コーヒーをいただけますか。|Could I have a coffee, please?
1|今日は休みです。|I'm off today. / Today is my day off.
1|彼は私の上司です。|He's my boss.
1|そのお店は月曜日は閉まっています。|The shop is closed on Mondays.
1|部屋に誰かいますか。|Is anyone in the room? / Is there anyone in the room?
1|私の両親は大阪出身です。|My parents are from Osaka.
1|このかばんは私のではありません。|This bag isn't mine.
1|会議は3時からです。|The meeting is at three.
1|あなたの誕生日はいつですか。|When is your birthday?
1|机の上にペンが2本あります。|There are two pens on the desk.
1|私はもう大丈夫です。|I'm okay now. / I'm all right now.
2|私は電車で通勤しています。|I go to work by train. / I commute by train.
2|彼女は毎日犬の散歩をします。|She walks her dog every day.
2|私は週に2回ジムに行きます。|I go to the gym twice a week.
2|私たちは毎晩一緒に夕食を食べます。|We have dinner together every night. / We eat dinner together every night.
2|彼は英語とフランス語を話します。|He speaks English and French.
2|その店は10時に開きます。|The store opens at ten.
2|私はたいてい寝る前に本を読みます。|I usually read before bed. / I usually read a book before I go to bed.
2|父は毎朝新聞を読みます。|My father reads the newspaper every morning.
2|このバスは駅に行きます。|This bus goes to the station.
2|私は甘いものが大好きです。|I love sweets.
3|私は朝ご飯を食べません。|I don't eat breakfast.
3|彼はお酒を飲みません。|He doesn't drink.
3|あなたは車を持っていますか。|Do you have a car?
3|彼女は日本語を話しますか。|Does she speak Japanese?
3|私はその映画を見ていません。|I haven't seen that movie. / I didn't see that movie.
3|今、時間はありますか。|Do you have time now?
3|私は彼の名前を知りません。|I don't know his name.
3|ここでたばこを吸ってはいけません。|Don't smoke here. / You can't smoke here.
3|その店は日曜日は開いていますか。|Is the store open on Sundays?
3|私はあまりテレビを見ません。|I don't watch TV much.
4|昨日は早く寝ました。|I went to bed early last night. / I went to bed early yesterday.
4|先週、京都に行きました。|I went to Kyoto last week.
4|彼女は昨日会社を休んだ。|She took a day off yesterday. / She was off work yesterday.
4|今朝、電車に乗り遅れた。|I missed the train this morning.
4|週末は何をしましたか。|What did you do on the weekend? / What did you do over the weekend?
4|私はその知らせを聞いて驚いた。|I was surprised to hear the news.
4|昨日は雨が降らなかった。|It didn't rain yesterday.
4|私は財布を家に忘れた。|I left my wallet at home.
4|昨夜はよく眠れましたか。|Did you sleep well last night?
4|私たちは3時間話した。|We talked for three hours.
5|今、料理をしているところです。|I'm cooking now.
5|彼は電話で話しています。|He's talking on the phone.
5|何をしているのですか。|What are you doing?
5|外は雪が降っています。|It's snowing outside.
5|私はその時シャワーを浴びていた。|I was taking a shower then. / I was taking a shower at that time.
5|あなたを待っていました。|I was waiting for you. / I've been waiting for you.
5|最近、英語のポッドキャストを聞いています。|I'm listening to English podcasts these days.
5|子どもたちは公園で遊んでいます。|The kids are playing in the park. / The children are playing in the park.
5|私は今、新しい仕事を探しています。|I'm looking for a new job now.
5|あなたが電話した時、私は寝ていました。|I was sleeping when you called.
6|後で電話します。|I'll call you later.
6|明日は雨が降るでしょう。|It will rain tomorrow. / It's going to rain tomorrow.
6|来月、引っ越す予定です。|I'm going to move next month. / I'm moving next month.
6|私が手伝いますよ。|I'll help you.
6|今夜は何をする予定ですか。|What are you going to do tonight? / What are you doing tonight?
6|彼女はきっと来ないと思う。|I don't think she'll come.
6|これからはもっと気をつけます。|I'll be more careful from now on.
6|私はたぶん家にいます。|I'll probably stay home. / I'll probably be at home.
6|来年、留学するつもりです。|I'm going to study abroad next year.
6|ドアを開けますね。|I'll get the door. / I'll open the door.
7|英語でメールを書けますか。|Can you write an email in English?
7|もっと野菜を食べたほうがいいよ。|You should eat more vegetables.
7|今日中にこれを終えなければならない。|I must finish this today. / I have to finish this today.
7|ここに座ってもいいですか。|May I sit here? / Can I sit here?
7|彼はもう家に着いているかもしれない。|He may be home already. / He might be home already.
7|心配しなくていいよ。|You don't have to worry.
7|私は速く走れません。|I can't run fast.
7|彼女に謝るべきだと思う。|I think you should apologize to her.
7|窓を開けてもいいですか。|Can I open the window? / May I open the window?
7|そろそろ行かなくちゃ。|I have to go now. / I should get going.
8|駅までどのくらいかかりますか。|How long does it take to get to the station?
8|どうしてそう思うのですか。|Why do you think so?
8|お仕事は何をされていますか。|What do you do?
8|週末はどうでしたか。|How was your weekend?
8|どちらのかばんがあなたのですか。|Which bag is yours?
8|トイレはどこですか。|Where is the restroom? / Where's the bathroom?
8|それはいくらですか。|How much is it?
8|何時に会いましょうか。|What time shall we meet?
8|誰がこれを作ったのですか。|Who made this?
8|どのくらいの頻度でジムに行きますか。|How often do you go to the gym?
9|何か飲む物が欲しい。|I want something to drink.
9|私は英語を話せるようになりたい。|I want to be able to speak English.
9|彼女は写真を撮るために京都に行った。|She went to Kyoto to take pictures.
9|彼は何と言えばいいかわからなかった。|He didn't know what to say.
9|今日はやることがたくさんある。|I have a lot of things to do today. / I have a lot to do today.
9|お会いできてうれしいです。|I'm glad to meet you. / Nice to meet you.
9|私は医者になることに決めた。|I decided to become a doctor.
9|この機械の使い方を教えてください。|Please tell me how to use this machine. / Can you show me how to use this machine?
9|私は彼に手伝ってくれるよう頼んだ。|I asked him to help me.
9|早起きするのは難しい。|It's hard to get up early.
10|私は朝走るのが好きです。|I like running in the morning.
10|彼は昨年たばこをやめた。|He quit smoking last year. / He stopped smoking last year.
10|雨がやんだ。|It stopped raining.
10|遅れてすみません。|Sorry for being late. / I'm sorry I'm late.
10|私は人前で話すのが苦手です。|I'm not good at speaking in public.
10|一緒に散歩に行くのはどうですか。|How about going for a walk together?
10|窓を開けてもかまいませんか。|Do you mind if I open the window? / Would you mind if I opened the window?
10|彼女は音楽を聞きながら勉強するのが好きだ。|She likes studying while listening to music.
10|私は英語の映画を見るのを楽しんだ。|I enjoyed watching an English movie.
10|新しいことを学ぶのはわくわくする。|Learning new things is exciting.
11|今日は昨日より暖かい。|It's warmer today than yesterday.
11|私の家は駅から一番遠い。|My house is the farthest from the station.
11|もう少しゆっくり話してもらえますか。|Could you speak a little more slowly?
11|これは私が今まで見た中で一番いい映画だ。|This is the best movie I've ever seen.
11|彼は私と同じくらいの年です。|He's about as old as I am. / He's about my age.
11|電車のほうがバスより速い。|The train is faster than the bus.
11|この問題は思ったより難しかった。|This problem was harder than I thought.
11|彼女はクラスで一番英語が上手だ。|She speaks English the best in the class. / She's the best English speaker in the class.
11|健康はお金より大切だ。|Health is more important than money.
11|日に日に暖かくなっている。|It's getting warmer day by day.
12|私の自転車が盗まれた。|My bike was stolen.
12|この窓は毎朝開けられます。|This window is opened every morning.
12|その歌は多くの若者に愛されている。|The song is loved by many young people.
12|私はその知らせに驚いた。|I was surprised by the news. / I was surprised at the news.
12|この部屋は掃除されていない。|This room hasn't been cleaned.
12|その店は10年前に開店した。|The shop was opened ten years ago. / The shop opened ten years ago.
12|彼は新しい部長に選ばれた。|He was chosen as the new manager.
12|このケーキは母が作った。|This cake was made by my mother.
12|会議は来週に延期された。|The meeting was put off until next week. / The meeting was postponed until next week.
12|私は雨にぬれた。|I got wet in the rain.
13|鍵をなくしてしまった。|I've lost my key.
13|彼はもう出かけました。|He's already left.
13|私は5年間英語を勉強しています。|I've been studying English for five years. / I've studied English for five years.
13|大阪に行ったことはありますか。|Have you ever been to Osaka?
13|最近、彼に会っていない。|I haven't seen him lately. / I haven't seen him recently.
13|ちょうど駅に着いたところです。|I've just arrived at the station. / I just got to the station.
13|まだ決めていません。|I haven't decided yet.
13|彼らは結婚して20年になる。|They've been married for twenty years.
13|あなたは何回京都に行ったことがありますか。|How many times have you been to Kyoto?
13|雨が3日間降り続いている。|It's been raining for three days.
14|これは私がずっと欲しかったかばんです。|This is the bag I've always wanted.
14|昨日会った女性は先生です。|The woman I met yesterday is a teacher.
14|私には英語を教えている友達がいます。|I have a friend who teaches English.
14|窓のそばに座っている男の子は私の息子です。|The boy sitting by the window is my son.
14|あなたが必要なものは全部ここにあります。|Everything you need is here.
14|これは祖父が撮った写真です。|This is a picture my grandfather took. / This is a photo taken by my grandfather.
14|私が住んでいる町は海の近くです。|The town I live in is near the sea.
14|彼女が作る料理はいつもおいしい。|The food she cooks is always delicious.
14|英語で書かれた手紙を受け取った。|I got a letter written in English.
14|それが私の言いたかったことです。|That's what I wanted to say.
15|雨が降っていたので、家にいました。|I stayed home because it was raining.
15|疲れているなら、休んだほうがいい。|If you're tired, you should take a break.
15|駅に着いたら、メッセージを送ります。|I'll send you a message when I get to the station.
15|私が帰宅した時、母は料理をしていた。|When I got home, my mother was cooking.
15|急がないと、電車に遅れるよ。|If you don't hurry, you'll miss the train.
15|彼が来るまでここで待ちます。|I'll wait here until he comes.
15|寝る前に歯をみがきなさい。|Brush your teeth before you go to bed.
15|彼は病気だったけれど、仕事に行った。|He went to work although he was sick. / Although he was sick, he went to work.
15|仕事が終わったあと、ジムに行った。|After I finished work, I went to the gym.
15|それは本当だと思いません。|I don't think it's true.
16|もしお金がたくさんあったら、世界中を旅するのに。|If I had a lot of money, I would travel around the world.
16|もっと時間があればいいのに。|I wish I had more time.
16|もし私が鳥だったら、あなたのところへ飛んでいけるのに。|If I were a bird, I could fly to you.
16|塩を取っていただけますか。|Could you pass me the salt? / Could you pass the salt, please?
16|少し手伝っていただけませんか。|Would you help me a little? / Could you help me a little?
16|写真を撮っていただけますか。|Could you take a picture of us? / Could you take our picture?
16|もし彼の電話番号を知っていれば、電話するのに。|If I knew his number, I would call him.
16|もう少し大きな声で話していただけますか。|Could you speak a little louder?
16|ここに座ってもよろしいですか。|Would it be all right if I sat here? / Do you mind if I sit here?
16|あの時もっと勉強しておけばよかった。|I wish I had studied harder then.
`;
