// /i/<id>: the link stored in each Apple reminder's URL field. Opens the app on the To-do tab.
export const onRequestGet = ({ request }) => Response.redirect(new URL('/#todo', request.url).toString(), 302);
