/**
 * Passwords of 10 characters or more that people choose most, in lower case. They are the first
 * a guesser tries. Shorter ones are refused by length, and one repeated character by a rule.
 */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set(
  `
  1234567890 12345678910 123456789a 1234567891 0123456789 01234567890 0987654321 9876543210 12345678901 123456789012
  1234567890a 1234567890q a1234567890 a123456789 q123456789 z123456789 qq123456789 aa123456789 1231231231 123123123123 1231234567
  1234512345 1234554321 1122334455 112233445566 1212121212 1020304050 1010101010 147258369a 1472583690 7894561230 789456123a
  qwertyuiop qwertyuiop123 qwertyuiop1 qwerty1234 qwerty12345 qwerty123456 qwerty123! qwertyqwerty qwerty7890 1234qwerty 123456qwerty
  12345qwert 12345qwerty 123qweasdzxc 123qwe123qwe qweasdzxc123 qweasdzxc1 qwe123qwe123 qwer1234qwer 1234qwerasdf asdfghjkl1
  asdfghjkl123 asdfghjklz asdfasdfasdf asdf1234asdf asdfghjkl; zxcvbnm123 zxcvbnm1234 zxcvbnm,./ 1q2w3e4r5t 1q2w3e4r5t6y 1q2w3e4r5t6y7u
  1q2w3e4r5t6y7u8i q1w2e3r4t5 q1w2e3r4t5y6 1qaz2wsx3edc 1qaz2wsx3edc4rfv 1qaz1qaz1qaz qazwsxedc1 qazwsxedc123 qazwsxedcrfv zaq12wsxcde3 zaq1zaq1zaq1
  !qaz2wsx3edc 1qazxsw23edc
  password12 password123 password1234 password12345 password123456 password01 password10 password11 password99 password00 password2020
  password2021 password2022 password2023 password2024 password2025 password2026 password!! password1! password12! password123! password@123
  password@1 passwordpassword mypassword mypassword1 mypassword123 newpassword newpassword1 newpassword123 thepassword yourpassword
  passw0rd12 passw0rd123 passw0rd1234 passw0rd! p@ssw0rd12 p@ssw0rd123 p@ssw0rd1234 p@ssword12 p@ssword123 pa$$word123 pa$$w0rd123 p@$$w0rd123
  admin12345 admin123456 admin1234567 administrator administrator1 adminadmin admin@1234 admin@12345 root123456 rootroot123 superadmin superuser1
  changeme12 changeme123 changeme1234 changeit123 letmein123 letmein1234 letmeinnow letmeinplease welcome123 welcome1234 welcome12345 welcome@123 welcome2024
  welcome2025 welcome2026 default123 secret1234 secret12345 secretpassword test123456 test1234567 testtest123 testpassword testing123 testing1234 demo123456 guest12345
  guest123456 user123456 user1234567 login12345 login123456 computer12 computer123 internet12 internet123 samsung123 google1234 facebook12
  facebook123 instagram1 instagram123 microsoft1 minecraft1 minecraft12 minecraft123 playstation playstation3 nintendo12 pokemon123 pokemon1234 fortnite12 fortnite123
  iloveyou12 iloveyou123 iloveyou1234 iloveyou11 iloveyou13 iloveyou22 iloveyou69 iloveyou!! iloveyouso iloveyoubaby iloveyou2 iloveyou143 iloveyousomuch loveyou123
  ilovemyself ilovejesus jesuschrist jesus12345 jesus123456 jesuslovesme godisgood1 godisgreat blessed123 mylove1234 lovelove123 lovelovelove forever123 sweetheart babygirl12
  babygirl123 princess12 princess123 princess1234 sunshine12 sunshine123 sunshine1234 butterfly1 butterfly123 beautiful1 beautiful123 chocolate1 chocolate123 strawberry
  football12 football123 football1234 baseball12 baseball123 basketball basketball1 basketball123 volleyball liverpool1 liverpool123 manchester manchester1 manutd1234 arsenal123 chelsea123
  barcelona1 barcelona123 realmadrid realmadrid1 realmadrid123 juventus123 superman12 superman123 superman1234 batman1234 batman12345 spiderman1 spiderman123 starwars12
  starwars123 dragon1234 dragon12345 dragonball dragonball1 monkey1234 monkey12345 shadow1234 shadow12345 master1234 master12345 killer1234 killer12345 hunter1234
  michael123 michael1234 michelle12 michelle123 jennifer12 jennifer123 jessica123 jessica1234 jordan1234 daniel1234 charlie123 charlie1234 anthony123 ashley1234
  alexander1 alexander123 elizabeth1 elizabeth123 christopher christopher1 christian1 christian123 nicholas123 stephanie1 veronica123
  abc1234567 abc12345678 abc123456789 abcd123456 abcd1234567 abcd12345678 abcde12345 abcde123456 abcdef1234 abcdef12345 abcdef123456 abcdefg123 abcdefg1234 abcdefg1234567
  abcdefghij abcdefghijk abcdefghijkl abcdefghijklmnopqrstuvwxyz abcabcabc1 abcabc123123 abc123abc123 aaaaaaaaa1 aaaa111111 aaa111aaa111 a1b2c3d4e5 a1b2c3d4e5f6
  1a2b3c4d5e 1a2b3c4d5e6f asd123456789 asdf123456 asdf1234567 qwe123456789 qwer123456 zxc123456789 zxcv123456 woaini1314 woaini1314520 woaini520 5201314520 1314520520
  whatever12 whatever123 trustno1234 blink182182 freedom123 freedom1234 nothing123 mustang123 mercedes123 harleydavidson lamborghini
  spring2024 spring2025 spring2026 summer2023 summer2024 summer2025 summer2026 autumn2024 autumn2025 winter2023 winter2024 winter2025 winter2026
  kineflare1 kineflare12 kineflare123 kineflare1234
  `
    .trim()
    .split(/\s+/),
);
