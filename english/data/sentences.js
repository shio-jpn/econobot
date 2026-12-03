/* 瞬間英作文の例文(日本語を見て2〜3秒で英語を口に出す)
   中学の文法を「1つの型ずつ」→「型を混ぜて」の順に、反射で言えるまで繰り返す。
   1行 = 「型の番号|日本語|英語」。同じ型に複数の正解がある時は英語を / で区切る(採点は最初の文を基準に似ているかを見る)。 */
window.GRAMMAR = [
  { id: 1,  name: 'be動詞(〜です)' },
  { id: 2,  name: '一般動詞の現在' },
  { id: 3,  name: '否定・疑問' },
  { id: 4,  name: '過去形' },
  { id: 5,  name: '進行形' },
  { id: 6,  name: '未来(will / be going to)' },
  { id: 7,  name: '助動詞(can / should / must / may)' },
  { id: 8,  name: '疑問詞(what / where / how …)' },
  { id: 9,  name: '不定詞(to 〜)' },
  { id: 10, name: '動名詞(〜ing)' },
  { id: 11, name: '比較' },
  { id: 12, name: '受け身' },
  { id: 13, name: '現在完了' },
  { id: 14, name: '関係代名詞・後ろから説明' },
  { id: 15, name: '接続詞(when / if / because)' },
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
`;
