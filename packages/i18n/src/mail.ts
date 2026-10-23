export const tokenMailTitles: Record<string, string> = {
  bootstrap: 'Первый вход администратора',
  invite: 'Приглашение в VEGA',
  reset: 'Восстановление пароля',
  email_change: 'Подтверждение новой почты',
};
export function tokenMail(purpose: string, url: string) {
  const title = tokenMailTitles[purpose];
  if (!title) throw new Error('UNKNOWN_MAIL_TEMPLATE');
  return {
    subject: 'VEGA — ' + title,
    text: `${title}\n${url}\nСсылка одноразовая. Если вы её не запрашивали, проигнорируйте письмо.`,
  };
}
export const noticeMail: Record<string, { subject: string; text: string }> = {
  mfa_recovered: {
    subject: 'VEGA восстановление MFA',
    text: 'Второй фактор восстановлен оператором. Все сессии отозваны. Войдите с паролем и настройте новый второй фактор. Если вы этого не запрашивали, свяжитесь с администратором.',
  },
  password_changed: {
    subject: 'VEGA пароль изменён',
    text: 'Пароль VEGA изменён. Остальные сессии отозваны.',
  },
  password_reset: {
    subject: 'VEGA пароль восстановлен',
    text: 'Пароль VEGA восстановлен. Все прежние сессии отозваны.',
  },
  email_change_requested: {
    subject: 'VEGA запрошена смена почты',
    text: 'Запрошена смена почты VEGA. До подтверждения новой почты адрес не изменяется.',
  },
  email_changed: {
    subject: 'VEGA почта изменена',
    text: 'Новая почта VEGA подтверждена. Остальные сессии отозваны.',
  },
};
