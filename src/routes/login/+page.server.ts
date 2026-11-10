import { fail,redirect } from '@sveltejs/kit';
import { createSession,isOwnerInitialized,SESSION_COOKIE,SESSION_MAX_AGE_SECONDS,verifyOwner } from '$lib/server/auth';
import type { Actions,PageServerLoad } from './$types';

export const load:PageServerLoad=()=>{
  if(!isOwnerInitialized()) redirect(303,'/setup');
};
export const actions:Actions={
  default:async({request,cookies})=>{
    const form=await request.formData();
    const password=String(form.get('password')??'');
    if(!password||password.length>1024||!(await verifyOwner(password))) return fail(400,{error:'Invalid password or login temporarily locked.'});
    cookies.set(SESSION_COOKIE,createSession(),{
      path:'/',httpOnly:true,sameSite:'strict',secure:false,maxAge:SESSION_MAX_AGE_SECONDS
    });
    redirect(303,'/dashboard');
  }
};
