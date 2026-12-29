import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonButton, IonContent, IonIcon, IonSpinner } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  arrowForwardOutline,
  eyeOffOutline,
  eyeOutline,
  lockClosedOutline,
  mailOutline,
  shieldCheckmarkOutline
} from 'ionicons/icons';
import { verifyPasswordResetCode, confirmPasswordReset } from 'firebase/auth';
import { auth } from '../../core/firebase';
import { AccessError, AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, IonButton, IonContent, IonIcon, IonSpinner],
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss']
})
export class LoginPage {
  email = '';
  password = '';
  activationCode = '';
  newPassword = '';
  confirmNewPassword = '';
  showPassword = false;
  loading = false;
  secondaryLoading = false;
  error = '';
  notice = '';
  needsVerification = false;

  constructor(
    private readonly access: AuthService,
    private readonly router: Router
  ) {
    addIcons({
      arrowForwardOutline,
      eyeOffOutline,
      eyeOutline,
      lockClosedOutline,
      mailOutline,
      shieldCheckmarkOutline
    });
  }

  async login(): Promise<void> {
    this.clearFeedback();
    if (!this.email.trim() || !this.password) {
      this.error = 'Ingresa tu correo electrónico y contraseña.';
      return;
    }

    this.loading = true;
    try {
      const key=this.password.trim();
      if(/^AP-[A-Za-z0-9_-]{10}$/.test(key)||key.startsWith('AP-TEMP:')){
        let code:string;
        if(key.startsWith('AP-TEMP:')){code=key.slice(8);}
        else{
          const response=await fetch('https://autoridad-politica-web--autoridadpolitica.us-central1.hosted.app/api/registro/activar-acceso',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:this.email.trim().toLowerCase(),clave:key})});
          const result=await response.json();
          if(!response.ok||typeof result.code!=='string'){this.error=result.error||'No fue posible activar el acceso.';return;}
          code=result.code;
        }
        const email=await verifyPasswordResetCode(auth,code);
        if(email.toLowerCase()!==this.email.trim().toLowerCase()){this.error='La clave no corresponde a este correo.';return;}
        this.activationCode=code;this.password='';this.newPassword='';this.confirmNewPassword='';return;
      }
      await this.access.login(this.email, this.password);
      await this.router.navigateByUrl('/dashboard', { replaceUrl: true });
    } catch (error) {
      this.needsVerification = error instanceof AccessError && error.reason === 'UNVERIFIED_EMAIL';
      this.error = this.readableError(error);
    } finally {
      this.loading = false;
    }
  }

  async activateAccess(): Promise<void>{
    if(this.loading||!this.activationCode)return;
    this.clearFeedback();
    if(this.newPassword.length<8){this.error='La contraseña debe tener al menos 8 caracteres.';return;}
    if(this.newPassword!==this.confirmNewPassword){this.error='Las contraseñas no coinciden.';return;}
    this.loading=true;
    try{
      await confirmPasswordReset(auth,this.activationCode,this.newPassword);
      this.cancelActivation();
      this.notice='Contraseña definitiva creada. Inicia sesión con tu correo y nueva contraseña.';
    }catch(error){
      const code=(error as {code?:string})?.code;
      if(code==='auth/expired-action-code'||code==='auth/invalid-action-code'){this.cancelActivation();this.error='La clave caducó o ya fue usada. Recupera tu contraseña por correo.';}
      else this.error=code==='auth/weak-password'?'Elige una contraseña más segura.':'No fue posible crear la contraseña. Inténtalo de nuevo.';
    }finally{this.loading=false;}
  }
  cancelActivation():void{
    this.activationCode='';this.newPassword='';this.confirmNewPassword='';this.password='';this.showPassword=false;this.clearFeedback();
  }

  async recoverPassword(): Promise<void> {
    this.clearFeedback();
    if (!this.email.trim()) {
      this.error = 'Escribe tu correo para enviarte las instrucciones de recuperación.';
      return;
    }

    this.secondaryLoading = true;
    try {
      await this.access.resetPassword(this.email);
      this.notice = 'Si existe una cuenta con ese correo, recibirás instrucciones para recuperar tu contraseña.';
    } catch (error) {
      this.error = this.readableError(error);
    } finally {
      this.secondaryLoading = false;
    }
  }

  async resendVerification(): Promise<void> {
    this.clearFeedback();
    if (!this.email.trim() || !this.password) {
      this.error = 'Escribe tu correo y contraseña para reenviar la verificación.';
      return;
    }
    this.secondaryLoading = true;
    try {
      await this.access.resendVerification(this.email, this.password);
      this.notice = 'Verificación enviada, si tu correo aún estaba pendiente. Revisa tu bandeja de entrada y Spam.';
    } catch (error) {
      this.error = this.readableError(error);
    } finally {
      this.secondaryLoading = false;
    }
  }

  private clearFeedback(): void {
    this.error = '';
    this.notice = '';
    this.needsVerification = false;
  }

  private readableError(error: unknown): string {
    if (error instanceof AccessError) return error.message;
    const code = typeof error === 'object' && error && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
    switch (code) {
      case 'auth/invalid-email':
        return 'El correo electrónico no es válido.';
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'El correo o la contraseña no son correctos.';
      case 'auth/user-disabled':
        return 'Esta cuenta se encuentra deshabilitada.';
      case 'auth/too-many-requests':
        return 'Se realizaron demasiados intentos. Prueba más tarde.';
      case 'auth/network-request-failed':
        return 'No hay conexión con el servidor. Comprueba internet e inténtalo de nuevo.';
      default:
        return 'No fue posible completar la operación. Inténtalo de nuevo.';
    }
  }
}
