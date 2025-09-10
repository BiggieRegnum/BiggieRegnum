const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const axios = require('axios');

// === Настройки (твои данные) ===
const TOKEN = 'MTQxMjkxMTQwMDQzODg2MTg0Ng.GNuSSX.w6Hsin7lRf4Qm_ZetlxLPaMSbiHADObelyqMEg';
const CLIENT_ID = '1412911400438861846';
const GUILD_ID = '1345862530102202369';
const SHEETS_URL = 'https://script.google.com/macros/s/AKfycbwXDjxLcFqnbG5N66hvPsH_1o879fyMJJWOmtEhus2Rglp7aRNqVpWAzS2-TWoU_fqqOA/exec';

// === Кэширование данных для ускорения работы ===
let cachedData = [], lastFetchTime = 0;
let cachedTopAll = {}, cachedTopWeek = {};
const CACHE_DURATION = 30000; // 30 секунд

// === Инициализация бота ===
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// === Регистрация команд ===
const commands = [
  new SlashCommandBuilder().setName('top').setDescription('Топ 10 игроков за всё время'),
  new SlashCommandBuilder().setName('topweek').setDescription('Топ 10 игроков за 7 дней'),
  new SlashCommandBuilder().setName('stats').setDescription('Личная статистика')
    .addStringOption(opt => opt.setName('statik').setDescription('Введите ваш statik').setRequired(true))
].map(c => c.toJSON());

const rest = new REST({ version: '10' }).setToken(TOKEN);
(async () => { await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands }); })();

// === Получение данных с кэшем ===
async function fetchSheetData() {
  const now = Date.now();
  if (now - lastFetchTime < CACHE_DURATION && cachedData.length) return cachedData;

  try {
    const res = await axios.get(SHEETS_URL);
    let data = Array.isArray(res.data) ? res.data : Object.values(res.data || {});
    cachedData = data.map(p => ({
      statik: String(p.statik || '').trim().toLowerCase(),
      name: String(p.name || 'Неизвестный'),
      damage: Number(p.damage) || 0,
      kills: Number(p.kills) || 0,
      date: p.date || new Date().toISOString(),
      result: p.result?.toString().trim().toLowerCase() || ""
    }));
    lastFetchTime = now;
    return cachedData;
  } catch (e) { console.error(e.message); return cachedData; }
}

// === Агрегация игроков и подсчёт Win rate ===
function aggregatePlayers(data) {
  const players = {};
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

  data.forEach(p => {
    if (!p.statik) return;
    if (!players[p.statik]) players[p.statik] = { statik: p.statik, name: p.name, damage: 0, kills: 0, caps: 0, wins: 0, damage7: 0, kills7: 0, caps7: 0, wins7: 0 };
    const pl = players[p.statik];
    const res = p.result;
    const dt = new Date(p.date).getTime();

    pl.damage += p.damage;
    pl.kills += p.kills;
    pl.caps++;
    if (res === 'win') pl.wins++;

    if (!isNaN(dt) && dt >= sevenDaysAgo) {
      pl.damage7 += p.damage;
      pl.kills7 += p.kills;
      pl.caps7++;
      if (res === 'win') pl.wins7++;
    }
  });

  cachedTopAll = formatTop(players, false);
  cachedTopWeek = formatTop(players, true);
  return players;
}

// === Форматирование топов с моноширинным шрифтом ===
function formatTop(players, last7 = false) {
  const pad = i => String(i + 1).padStart(2, ' ');
  const top = key => Object.values(players)
    .sort((a, b) => (b[last7 ? key + '7' : key] || 0) - (a[last7 ? key + '7' : key] || 0))
    .slice(0, 10)
    .map((p, i) => `\`\`\`${pad(i)} ${p.name.padEnd(20, ' ')} (${p.statik.padEnd(6, ' ')}) — ${String(p[last7 ? key + '7' : key] || 0).padStart(5, ' ')}\`\`\``)
    .join('\n');
  return { topDamage: top('damage'), topKills: top('kills'), topCaps: top('caps') };
}

// === События бота ===
client.once('clientReady', () => console.log(`Бот запущен как ${client.user.tag}`));

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;

  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const data = await fetchSheetData();
    if (!data.length) return interaction.editReply({ content: 'Нет данных для отображения' });

    const players = aggregatePlayers(data);
    const cmd = interaction.commandName;

    if (cmd === 'top' || cmd === 'topweek') {
      const tops = cmd === 'topweek' ? cachedTopWeek : cachedTopAll;
      const embed = new EmbedBuilder()
        .setTitle(cmd === 'topweek' ? '📊 Топ 10 игроков за 7 дней' : '📊 Топ 10 игроков за всё время')
        .setColor(0x1F8B4C)
        .addFields(
          { name: '🏹 Урон', value: tops.topDamage, inline: true },
          { name: '🔪 Киллы', value: tops.topKills, inline: true },
          { name: '⚔ Капты', value: tops.topCaps, inline: true }
        );
      await interaction.editReply({ embeds: [embed] });
    }

    if (cmd === 'stats') {
      const statik = String(interaction.options.getString('statik')).trim().toLowerCase();
      const player = players[statik];
      if (!player) return interaction.editReply({ content: `Игрок с statik "${statik}" не найден` });

      const winRate = player.caps ? ((player.wins / player.caps) * 100).toFixed(1) : '0.0';
      const winRate7 = player.caps7 ? ((player.wins7 / player.caps7) * 100).toFixed(1) : '0.0';

      const embed = new EmbedBuilder()
        .setTitle(`📌 Статистика ${player.name} (${player.statik})`)
        .setColor(0x1F8B4C)
        .addFields(
          { name: '🏹 Урон за все капты', value: player.damage.toString(), inline: true },
          { name: 'Средний урон', value: (player.damage / player.caps).toFixed(0), inline: true },
          { name: '🔪 Киллы за все капты', value: player.kills.toString(), inline: true },
          { name: 'Средние киллы', value: (player.kills / player.caps).toFixed(1), inline: true },
          { name: '⚔ Сыгранные капты', value: player.caps.toString(), inline: true },
          { name: 'Win rate', value: `${winRate}%`, inline: true },
          { name: 'За последние 7 дней',
            value: `Урон: ${player.damage7}\nКиллы: ${player.kills7}\nКапты: ${player.caps7}\nWin rate: ${winRate7}%`,
            inline: false
          }
        );

      await interaction.editReply({ embeds: [embed] });
    }

  } catch (err) {
    console.error(err);
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply({ content: 'Ошибка при обработке команды.' });
    } else {
      await interaction.reply({ content: 'Ошибка при обработке команды.', flags: MessageFlags.Ephemeral });
    }
  }
});

client.login(TOKEN).catch(err => console.error('Ошибка логина:', err.message));