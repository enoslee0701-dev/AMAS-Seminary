import { HandHeart, Music, BookOpen, Mic2, Coffee } from 'lucide-react';
import type { RoomType, BibleChapter, Song } from './types';

export const THEME_CONFIGS: Record<RoomType, { icon: any, color: string, bg: string, desc: string, label: string, guide: string[] }> = {
  prayer: {
    label: '祷告室',
    icon: HandHeart,
    color: 'text-rose-500',
    bg: 'bg-rose-50',
    desc: '同心合意，为国度祷告。',
    guide: [
        "房主可以编辑「本次祷告主题」，房内成员都会看到。",
        "在「祷告分享」写下需要代祷的事，也可以匿名。",
        "点「我为你祷告」为别人的分享代祷。"
    ]
  },
  praise: {
    label: '赞美室',
    icon: Music,
    color: 'text-amber-500',
    bg: 'bg-amber-50',
    desc: '用诗歌和颂词，将荣耀归给神。',
    // 原文写「点歌」「所有人跟着音乐一起敬拜」——App 内没有任何音频播放能力，
    // 也没有跨设备同步。取得诗歌版权授权、真正能播之前，不要写回这些话。
    guide: [
        "点击顶部可以查看推荐诗歌清单。",
        "App 内暂不提供诗歌播放，可自行使用其他播放设备一同敬拜。",
        "成员列表显示此刻也在房间里的人。"
    ]
  },
  bible: {
    label: '读经室',
    icon: BookOpen,
    color: 'text-blue-500',
    bg: 'bg-blue-50',
    desc: '每日共读圣经，在话语中得着喂养。',
    // 自己翻页不广播；只有主持人点「带领大家读」才会带动跟随的人（P1-2）。
    guide: [
        "点经文上方的章节名可以换到别的书卷，全本和合本离线也能读。",
        "点一节经文可以记住读到哪里，下次进来会回到这一节。",
        "你自己翻页只影响自己的屏幕；主持人带领大家读时，跟随的人会一起翻过去。"
    ]
  },
  preaching: {
    label: '讲道室',
    icon: Mic2,
    color: 'text-purple-500',
    bg: 'bg-purple-50',
    desc: '宣讲神的话语，造就听众的生命。',
    // 原来前两条承诺「录音」「录完分享」—— 界面上从来没有录音入口（OPEN_ISSUES #41），
    // 谁能录、要不要告知在场的人还待人决定。接通之前不写进承诺。
    guide: [
        "可以在「讲章提纲」里写提纲或听道笔记，只存在这台设备上。",
        "实时语音尚未开放，成员之间还不能互相听见。"
    ]
  },
  fellowship: {
    label: '交通室',
    icon: Coffee,
    color: 'text-emerald-500',
    bg: 'bg-emerald-50',
    desc: '肢体交通，分享生活点滴与恩典。',
    // 只写已经接通的：分享墙（P1-3，复用祷告室的分享机制）。
    // 「举手上麦」仍送不到任何人、实时语音仍未开放 —— 不写进承诺。
    guide: [
        "在分享墙写下生活点滴或感恩的事，仅本房间成员可见，可以匿名。",
        "看到弟兄姊妹的分享，可以点「为此代祷」记下你的代祷。",
        "实时语音尚未开放，成员之间还不能互相听见。"
    ]
  }
};

export const BIBLE_STRUCTURE = {
  OT: [
    { name: "创世记", chapters: 50 }, { name: "出埃及记", chapters: 40 }, { name: "利未记", chapters: 27 },
    { name: "民数记", chapters: 36 }, { name: "申命记", chapters: 34 }, { name: "约书亚记", chapters: 24 },
    { name: "士师记", chapters: 21 }, { name: "路得记", chapters: 4 }, { name: "撒母耳记上", chapters: 31 },
    { name: "撒母耳记下", chapters: 24 }, { name: "列王纪上", chapters: 22 }, { name: "列王纪下", chapters: 25 },
    { name: "历代志上", chapters: 29 }, { name: "历代志下", chapters: 36 }, { name: "以斯拉记", chapters: 10 },
    { name: "尼希米记", chapters: 13 }, { name: "以斯帖记", chapters: 10 }, { name: "约伯记", chapters: 42 },
    { name: "诗篇", chapters: 150 }, { name: "箴言", chapters: 31 }, { name: "传道书", chapters: 12 },
    { name: "雅歌", chapters: 8 }, { name: "以赛亚书", chapters: 66 }, { name: "耶利米书", chapters: 52 },
    { name: "耶利米哀歌", chapters: 5 }, { name: "以西结书", chapters: 48 }, { name: "但以理书", chapters: 12 },
    { name: "何西阿书", chapters: 14 }, { name: "约珥书", chapters: 3 }, { name: "阿摩司书", chapters: 9 },
    { name: "俄巴底亚书", chapters: 1 }, { name: "约拿书", chapters: 4 }, { name: "弥迦书", chapters: 7 },
    { name: "那鸿书", chapters: 3 }, { name: "哈巴谷书", chapters: 3 }, { name: "西番雅书", chapters: 3 },
    { name: "哈该书", chapters: 2 }, { name: "撒迦利亚书", chapters: 14 }, { name: "玛拉基书", chapters: 4 }
  ],
  NT: [
    { name: "马太福音", chapters: 28 }, { name: "马可福音", chapters: 16 }, { name: "路加福音", chapters: 24 },
    { name: "约翰福音", chapters: 21 }, { name: "使徒行传", chapters: 28 }, { name: "罗马书", chapters: 16 },
    { name: "哥林多前书", chapters: 16 }, { name: "哥林多后书", chapters: 13 }, { name: "加拉太书", chapters: 6 },
    { name: "以弗所书", chapters: 6 }, { name: "腓立比书", chapters: 4 }, { name: "歌罗西书", chapters: 4 },
    { name: "帖撒罗尼迦前书", chapters: 5 }, { name: "帖撒罗尼迦后书", chapters: 3 }, { name: "提摩太前书", chapters: 6 },
    { name: "提摩太后书", chapters: 4 }, { name: "提多书", chapters: 3 }, { name: "腓利门书", chapters: 1 },
    { name: "希伯来书", chapters: 13 }, { name: "雅各书", chapters: 5 }, { name: "彼得前书", chapters: 5 },
    { name: "彼得后书", chapters: 3 }, { name: "约翰一书", chapters: 5 }, { name: "约翰二书", chapters: 1 },
    { name: "约翰三书", chapters: 1 }, { name: "犹大书", chapters: 1 }, { name: "启示录", chapters: 22 }
  ]
};

/** 打开读经室第一眼就要看到的两章，不等整本加载。内容与 public/scripture/cuv.json 逐字一致。 */
export const INITIAL_BIBLE_DATA: BibleChapter[] = [
  {
    book: "创世记",
    chapter: 1,
    content: [
      "1 起初，神创造天地。",
      "2 地是空虚混沌，渊面黑暗；神的灵运行在水面上。",
      "3 神说：“要有光”，就有了光。",
      "4 神看光是好的，就把光暗分开了。",
      "5 神称光为“昼”，称暗为“夜”。有晚上，有早晨，这是头一日。",
      "6 神说：“诸水之间要有空气，将水分为上下。”",
      "7 神就造出空气，将空气以下的水、空气以上的水分开了。事就这样成了。",
      "8 神称空气为“天”。有晚上，有早晨，是第二日。",
      "9 神说：“天下的水要聚在一处，使旱地露出来。”事就这样成了。",
      "10 神称旱地为“地”，称水的聚处为“海”。神看着是好的。",
      "11 神说：“地要发生青草和结种子的菜蔬，并结果子的树木，各从其类，果子都包着核。”事就这样成了。",
      "12 于是地发生了青草和结种子的菜蔬，各从其类；并结果子的树木，各从其类；果子都包着核。神看着是好的。",
      "13 有晚上，有早晨，是第三日。",
      "14 神说：“天上要有光体，可以分昼夜，作记号，定节令、日子、年岁，",
      "15 并要发光在天空，普照在地上。”事就这样成了。",
      "16 于是神造了两个大光，大的管昼，小的管夜，又造众星，",
      "17 就把这些光摆列在天空，普照在地上，",
      "18 管理昼夜，分别明暗。神看着是好的。",
      "19 有晚上，有早晨，是第四日。",
      "20 神说：“水要多多滋生有生命的物；要有雀鸟飞在地面以上，天空之中。”",
      "21 神就造出大鱼和水中所滋生各样有生命的动物，各从其类；又造出各样飞鸟，各从其类。神看着是好的。",
      "22 神就赐福给这一切，说：“滋生繁多，充满海中的水；雀鸟也要多生在地上。”",
      "23 有晚上，有早晨，是第五日。",
      "24 神说：“地要生出活物来，各从其类；牲畜、昆虫、野兽，各从其类。”事就这样成了。",
      "25 于是神造出野兽，各从其类；牲畜，各从其类；地上一切昆虫，各从其类。神看着是好的。",
      "26 神说：“我们要照着我们的形像、按着我们的样式造人，使他们管理海里的鱼、空中的鸟、地上的牲畜，和全地，并地上所爬的一切昆虫。”",
      "27 神就照着自己的形像造人，乃是照着他的形像造男造女。",
      "28 神就赐福给他们，又对他们说：“要生养众多，遍满地面，治理这地，也要管理海里的鱼、空中的鸟，和地上各样行动的活物。”",
      "29 神说：“看哪，我将遍地上一切结种子的菜蔬和一切树上所结有核的果子全赐给你们作食物。",
      "30 至于地上的走兽和空中的飞鸟，并各样爬在地上有生命的物，我将青草赐给它们作食物。”事就这样成了。",
      "31 神看着一切所造的都甚好。有晚上，有早晨，是第六日。",
    ],
  },
  {
    book: "诗篇",
    chapter: 23,
    content: [
      "1 耶和华是我的牧者，我必不致缺乏。",
      "2 他使我躺卧在青草地上，领我在可安歇的水边。",
      "3 他使我的灵魂苏醒，为自己的名引导我走义路。",
      "4 我虽然行过死荫的幽谷，也不怕遭害，因为你与我同在；你的杖，你的竿，都安慰我。",
      "5 在我敌人面前，你为我摆设筵席；你用油膏了我的头，使我的福杯满溢。",
      "6 我一生一世必有恩惠慈爱随着我；我且要住在耶和华的殿中，直到永远。",
    ],
  },
];

export const PRAISE_SONGS: Song[] = [
  { id: 's1', title: '这一生最美的祝福', artist: '赞美之泉', duration: '04:20' },
  { id: 's2', title: '恩典之路', artist: '赞美之泉', duration: '03:45' },
  { id: 's3', title: '如鹿切慕溪水', artist: '约书亚乐团', duration: '05:10' },
];
