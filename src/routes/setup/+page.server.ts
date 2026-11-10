import { fail,redirect } from '@sveltejs/kit';
import { createOwner,createSession,isOwnerInitialized,SESSION_COOKIE,SESSION_MAX_AGE_SECONDS } from '$lib/server/auth';
import type { Actions,PageServerLoad } from './$types';

export const load:PageServerLoad=()=>{
  if(isOwnerInitialized()) redirect(303,'/login');
};
export const actions:Actions={
  default:async({request,cookies})=>{
    const form=await request.formData();
    const name=String(form.get('name')??'').trim();
    const password=String(form.get('password')??'');
    const confirmation=String(form.get('confirmation')??'');
    if(!name||name.length>80) return fail(400,{error:'Enter a name up to 80 characters.'});
    if(password.length<12||password.length>1024) return fail(400,{error:'Use a password between 12 and 1024 characters.'});
    if(password!==confirmation) return fail(400,{error:'Passwords do not match.'});
    try {
      await createOwner(name,password);
      cookies.set(SESSION_COOKIE,createSession(),{
        path:'/',httpOnly:true,sameSite:'strict',secure:false,maxAge:SESSION_MAX_AGE_SECONDS
      });
    } catch(error) {
      return fail(409,{error:error instanceof Error?error.message:'Unable to create the owner account.'});
    }
    redirect(303,'/dashboard');
  }
};
